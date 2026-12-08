// The shared daily flow ("Muse make") — pick ideas → write scripts in
// each page's style (brain) → attach the caption plan → send to Drafts.
//
// ONE function, used by every path that runs the daily flow: the CLI
// (src/make.js), the server's scheduler (src/scheduler.js) and the
// first-boot run (src/server.js). No duplicated pick/script/autopilot
// logic anywhere — the CLI is a thin wrapper that prints the summary
// this returns. Nothing posts here: drafts wait for your OK unless
// autopilot is ON, in which case the next draft is approved for the
// next posting time (the same explicit step the API exposes).
//
// Takes state + config (+ brains) and mutates state in place, like
// runDailyPick does; the caller owns saving state.
import { loadBrains, saveBrains, applyOutcomeToBrains } from "./brain.js";
import { runDailyPick } from "./picks.js";
import { approveNextAtPostingTime, nextPostingTime } from "./autopilot.js";
import { loadConnections } from "./connections.js";
import { createCrossPostsForDraft } from "./crosspost.js";
import { repairStaleDrafts } from "./draft-repair.js";

export async function runMake(state, config, brains = loadBrains()) {
  // Repair first: drafts from older make runs have no script or
  // caption plan and fail the quality review forever. Rebuild them
  // from their own pick data so they are postable again — before the
  // daily pick adds fresh drafts. Idempotent: good drafts are left
  // alone, so running make twice never rewrites anything.
  const repaired = repairStaleDrafts(state, brains);
  const { picks, newDrafts } = await runDailyPick(state, config, brains);

  // Learning brains: decisions made since the last run (approved /
  // posted / rejected, by hand or by autopilot) are recorded back
  // into the page brains — the hook that worked, the topic that
  // didn't — so the next script leans on what worked. Runs on every
  // make (CLI, scheduler tick, first boot) and is idempotent: a
  // draft is learned once, tracked in brains.learnedDraftIds. The
  // brains are saved here because the CLI and the scheduler both
  // call runMake without saving brains themselves.
  const learnedOutcomes = applyOutcomeToBrains(state, brains);
  if (learnedOutcomes.learned.length > 0) saveBrains(brains);

  let autopilotNote;
  if (state.autopilot) {
    const connections = loadConnections();
    const res = approveNextAtPostingTime(state, config.postingTimes, new Date(), connections);
    if (res.ok) {
      // The approved draft gets its cross-post records now, scheduled
      // for its posting time (paused platforms are skipped).
      createCrossPostsForDraft(state, res.draft, { scheduledFor: res.scheduledFor, connections });
      autopilotNote = `Autopilot is on — approved "${res.draft.title}" for ${res.scheduledFor}.`;
    } else {
      autopilotNote = `Autopilot is on — ${res.reason}`;
    }
  } else {
    autopilotNote = "Autopilot is off.";
  }

  const picked = picks.filter((p) => p.status === "picked").length;
  return {
    picks,
    newDrafts,
    picked,
    repaired,
    learned: learnedOutcomes,
    autopilotNote,
    nextPost: nextPostingTime(new Date(), config.postingTimes),
    date: new Date().toISOString().slice(0, 10),
  };
}
