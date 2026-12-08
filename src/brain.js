// Brains — per-page style profiles + one central designer brain.
// Data-driven JSON, zero dependencies. Brains are loaded from
// data/brains.json (seeded from the fixture pages on first run) and are
// used when a draft's script is written, so each draft carries its
// page's style plus the shared brand guidelines.
//
// NOTE on evidence: "Brains" was reel-only evidence on Katran's side,
// not website-confirmed (see docs/KATRAN_EVIDENCE.md). This module is
// our own implementation of the described idea — a style profile per
// page and shared guidelines — not a copy of any Katran internals.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const dataDir = join(dirname(fileURLToPath(import.meta.url)), "..", "data");
const brainsFile = join(dataDir, "brains.json");

// Seeded from the fixture pages in data/seed-reels.json: the hooks that
// actually worked there, and the tone each page's winning reels use.
// Edit data/brains.json to teach a page a new style — no code changes.
//
// Learning fields: `learned` (short notes from past draft outcomes),
// `rejectedTopics` (topics that were rejected, so they are not
// re-pitched), and top-level `learnedDraftIds` (draft ids whose
// outcome is already recorded, so a run never learns the same draft
// twice). See learnFromOutcome / applyOutcomeToBrains below.
export function defaultBrains() {
  return {
    designer: {
      name: "Designer brain",
      brandGuidelines: [
        "Hook in the first 6 seconds — say the payoff before the setup.",
        "Plain words, no jargon; one idea per reel.",
        "9:16 vertical; the creator's real voice only, no AI voice.",
        "End with one clear takeaway the viewer can act on today.",
      ],
      formats: ["Explainer", "List", "Story"],
      competitorNotes: [
        "Pages that win in this niche lead with a rupee number, not a definition.",
        "Lists work when each item is one line; stories work when the number comes first.",
      ],
    },
    pages: {
      "@financewala": {
        handle: "@financewala",
        tone: "Plain-spoken, rupee-first, like explaining to a friend over chai.",
        formats: ["Explainer", "List", "Story"],
        hooksThatWorked: [
          "Your salary didn't shrink. Your money did.",
          "50% needs. 30% wants. 20% future you.",
          "One hundred rupees. Every single day.",
        ],
        learned: [],
        rejectedTopics: [],
        notes: "Leads with the salary/inflation pain point; short sentences.",
      },
      "@moneymind": {
        handle: "@moneymind",
        tone: "Quick maths, direct comparisons, no fluff.",
        formats: ["Explainer", "List"],
        hooksThatWorked: [
          "Five minutes of maths, years of difference.",
          "Three traps, one card.",
        ],
        learned: [],
        rejectedTopics: [],
        notes: "Wins on head-to-head comparisons (EMI vs SIP, card traps).",
      },
    },
    // Draft ids whose outcome has already been learned — see
    // applyOutcomeToBrains. Kept at the top level so it survives
    // loadBrains' shallow merge of the saved file.
    learnedDraftIds: [],
  };
}

export function loadBrains() {
  if (!existsSync(brainsFile)) {
    const brains = defaultBrains();
    saveBrains(brains);
    return brains;
  }
  try {
    return { ...defaultBrains(), ...JSON.parse(readFileSync(brainsFile, "utf8")) };
  } catch {
    return defaultBrains();
  }
}

export function saveBrains(brains) {
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(brainsFile, JSON.stringify(brains, null, 2));
}

// Fallback for a page with no brain yet: the designer brain's defaults.
export function getPageBrain(brains, handle) {
  return brains.pages?.[handle] ?? {
    handle,
    tone: "Plain-spoken, one idea, no jargon.",
    formats: brains.designer?.formats ?? ["Explainer", "List", "Story"],
    hooksThatWorked: [],
    notes: "No style profile yet — using the shared brand guidelines.",
  };
}

// Write a draft script for a pick, in the page's style and inside the
// central guidelines. Deterministic template, not generated prose: the
// hook and title come from the picked reel, the beats follow its shape.
// Returns { text, beats, style } — the draft stores all three.
export function writeScript(pick, pageBrain, designerBrain) {
  const hook = pick.hook || pick.title;
  const guidelines = designerBrain?.brandGuidelines ?? [];
  const beatsByFormat = {
    Explainer: [
      `Hook (first 6 seconds): ${hook}`,
      "The problem in one line — what it costs you.",
      "The number that proves it.",
      "What to do instead, in one step.",
      "Takeaway: one thing to do today.",
    ],
    List: [
      `Hook (first 6 seconds): ${hook}`,
      "Item one — the biggest one first.",
      "Item two — the one people miss.",
      "Item three — the quick win.",
      "Takeaway: one thing to do today.",
    ],
    Story: [
      `Hook (first 6 seconds): ${hook}`,
      "The setup — one small number, every day.",
      "The turn — what it adds up to.",
      "Takeaway: one thing to do today.",
    ],
  };
  const beats = beatsByFormat[pick.format] ?? beatsByFormat.Explainer;
  const text = [
    `${hook}`,
    `This is about: ${pick.title}.`,
    ...beats.slice(1),
  ].join(" ");
  return {
    text,
    beats,
    style: {
      page: pageBrain.handle,
      tone: pageBrain.tone,
      formats: pageBrain.formats,
      guidelines,
    },
  };
}

// ------------------------------------------------------------------
// Learning brains — OUR feedback loop, not a Katran website fact.
// Katran's site never mentions brains or learning (0 matches for
// "brain" or "learn" on the homepage/privacy pages, checked
// 2026-12-08); the "brain learns from what goes viral" line is
// reel-only. This is our own implementation: when a draft's outcome
// is known (approved / posted / rejected), record it back into that
// page's brain so the next script leans on what worked and avoids
// what didn't. The caller owns persisting via saveBrains.
// ------------------------------------------------------------------

// Caps keep the learned lists readable: the newest entries win.
export const MAX_HOOKS_WORKED = 10;
export const MAX_REJECTED_TOPICS = 10;
export const MAX_LEARNED_NOTES = 20;

// Decisions that count as "this worked" vs "this didn't".
export const POSITIVE_DECISIONS = ["approved", "posted-now"];
export const NEGATIVE_DECISIONS = ["rejected"];

// Lifecycle history events that carry a decision, mapped to the
// outcome decision they mean. "posted" is the history event for a
// post-now decision; "autopilot-approved" is the extra event the
// autopilot path adds alongside "approved" for the same draft.
export const DECISION_EVENTS = {
  approved: "approved",
  posted: "posted-now",
  "autopilot-approved": "approved",
  rejected: "rejected",
};

// Make sure a page brain has the learning lists (brains saved before
// learning existed don't). Mutates and returns the brain.
export function ensureLearnFields(pageBrain) {
  if (!Array.isArray(pageBrain.hooksThatWorked)) pageBrain.hooksThatWorked = [];
  if (!Array.isArray(pageBrain.learned)) pageBrain.learned = [];
  if (!Array.isArray(pageBrain.rejectedTopics)) pageBrain.rejectedTopics = [];
  return pageBrain;
}

// Append `value` to `list` without duplicates, keeping at most `cap`
// entries — the newest entries are kept.
function pushCapped(list, value, cap) {
  if (!value) return list;
  const next = list.filter((v) => v !== value);
  next.push(value);
  return next.slice(-cap);
}

// Record one draft's outcome into its page's brain.
//   draft: the draft (needs id, page, hook, title, shape; score/views optional)
//   outcome: { decision: "approved" | "posted-now" | "rejected",
//              views?, score?, date? } — date "YYYY-MM-DD", defaults to today.
//   resolvedPage: page resolved by the caller when the draft itself
//     has none — the pick's page, then draft.style.page (see
//     applyOutcomeToBrains). A draft with no page anywhere is NOT
//     learned: attributing its outcome to a blank page would create a
//     phantom brains.pages[""] brain (blank heading, duplicated notes).
//     The draft is left unmarked, so a later repair can attribute it.
// Approved / posted-now: the hook joins hooksThatWorked (deduped,
// capped) and a short note records the hook, score and format.
// Rejected: the draft's topic (its title) joins rejectedTopics and
// the note records it as a topic to avoid.
// Returns { applied, note } — applied is false when the draft was
// already learned (its id is in brains.learnedDraftIds), the
// decision is unknown, or no page can be resolved, so re-running
// never double-counts. The caller owns saveBrains.
export function learnFromOutcome(brains, draft, outcome, resolvedPage) {
  if (!brains || typeof brains !== "object") throw new Error("learnFromOutcome needs brains");
  if (!draft || typeof draft !== "object") throw new Error("learnFromOutcome needs a draft");
  const decision = outcome?.decision;
  if (!POSITIVE_DECISIONS.includes(decision) && !NEGATIVE_DECISIONS.includes(decision)) {
    return { applied: false, reason: `Unknown decision: ${decision}` };
  }
  if (!Array.isArray(brains.learnedDraftIds)) brains.learnedDraftIds = [];
  if (draft.id && brains.learnedDraftIds.includes(draft.id)) {
    return { applied: false, reason: `Draft ${draft.id} already learned` };
  }

  // Page resolution: the draft's own page first, then the page the
  // caller resolved from the draft's pick / style. Never fall back
  // to "" — a blank page is not a page, and keying brains by it
  // creates the phantom brain the live test found.
  const handle = draft.page || resolvedPage || draft.style?.page || "";
  if (!handle) {
    return { applied: false, reason: "no page — cannot attribute outcome" };
  }
  if (!brains.pages) brains.pages = {};
  if (!brains.pages[handle]) {
    // First time this page is learned from: persist the fallback
    // brain so the notes land somewhere that survives a reload.
    brains.pages[handle] = getPageBrain(brains, handle);
  }
  const pageBrain = ensureLearnFields(brains.pages[handle]);

  const date = outcome?.date ?? new Date().toISOString().slice(0, 10);
  const scorePart =
    outcome?.score !== undefined && outcome?.score !== null ? ` (${outcome.score}x)` : "";
  const formatPart = draft.shape ? `, ${draft.shape} format` : "";
  let note;
  if (POSITIVE_DECISIONS.includes(decision)) {
    if (draft.hook) {
      pageBrain.hooksThatWorked = pushCapped(pageBrain.hooksThatWorked, draft.hook, MAX_HOOKS_WORKED);
    }
    const verb = decision === "posted-now" ? "Posted" : "Approved";
    note = `${verb} ${date}: hook '${draft.hook || draft.title}' worked${scorePart}${formatPart}.`;
  } else {
    pageBrain.rejectedTopics = pushCapped(pageBrain.rejectedTopics, draft.title || draft.hook || draft.id, MAX_REJECTED_TOPICS);
    note = `Rejected ${date}: '${draft.title || draft.hook || draft.id}' — topic to avoid.`;
  }
  pageBrain.learned = pushCapped(pageBrain.learned, note, MAX_LEARNED_NOTES);
  if (draft.id) brains.learnedDraftIds.push(draft.id);
  return { applied: true, note };
}

// Scan state.drafts for decision events not yet learned and apply
// them to the brains. A draft is learned once: brains.learnedDraftIds
// records every draft id already applied, so re-running (every make
// run, every scheduler tick) never double-counts. The first decision
// event in a draft's history wins — a draft only ever gets one
// decision (the API refuses a second), and the autopilot path adds
// both "approved" and "autopilot-approved" for the same draft, which
// is still one outcome.
// Returns { learned: [draftId, ...], notes: [note, ...] } — empty
// when nothing new happened. The caller owns saveBrains when
// learned.length > 0.
export function applyOutcomeToBrains(state, brains) {
  const learned = [];
  const notes = [];
  const picksById = new Map((state?.picks ?? []).map((p) => [p.id, p]));
  for (const draft of state?.drafts ?? []) {
    if (!draft || !draft.id) continue;
    if (Array.isArray(brains?.learnedDraftIds) && brains.learnedDraftIds.includes(draft.id)) continue;
    const decisionEvent = (draft.history ?? []).find((h) => Object.hasOwn(DECISION_EVENTS, h.event));
    if (!decisionEvent) continue;
    const pick = picksById.get(draft.pickId);
    // Page resolution for learning: the draft's page, then its
    // pick's page, then the page its script style recorded. A draft
    // with none of those is skipped by learnFromOutcome — never
    // learned into a phantom "" brain.
    const resolvedPage = draft.page || pick?.page || draft.style?.page || "";
    const result = learnFromOutcome(brains, draft, {
      decision: DECISION_EVENTS[decisionEvent.event],
      score: draft.score ?? pick?.score,
      views: pick?.views,
      date: typeof decisionEvent.at === "string" ? decisionEvent.at.slice(0, 10) : undefined,
    }, resolvedPage);
    if (result.applied) {
      learned.push(draft.id);
      notes.push(result.note);
    }
  }
  return { learned, notes };
}
