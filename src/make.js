#!/usr/bin/env node
// Muse make — the full daily flow, the way Katran's /katran:make does
// it: pick ideas → write scripts in each page's style (brain) → attach
// the caption plan → send to Drafts → print a run summary.
//
// Wording says Muse throughout. Nothing posts here: drafts wait for
// your OK unless autopilot is ON, in which case the next draft is
// approved for the next posting time (explicit step — this project has
// no background scheduler yet).
import { config } from "./config.js";
import { loadState, saveState } from "./store.js";
import { loadBrains } from "./brain.js";
import { runDailyPick } from "./picks.js";
import { approveNextAtPostingTime, nextPostingTime } from "./autopilot.js";

const state = loadState();
const brains = loadBrains();
const { picks, newDrafts } = await runDailyPick(state, config, brains);

let autopilotNote;
if (state.autopilot) {
  const res = approveNextAtPostingTime(state, config.postingTimes);
  autopilotNote = res.ok
    ? `Autopilot is on — approved "${res.draft.title}" for ${res.scheduledFor}.`
    : `Autopilot is on — ${res.reason}`;
} else {
  autopilotNote = "Autopilot is off.";
}
saveState(state);

const picked = picks.filter((p) => p.status === "picked").length;
const today = new Date().toISOString().slice(0, 10);
console.log(`Muse make — ${today}`);
console.log(`Picked ${picked} ideas…`);
console.log(`Wrote ${newDrafts.length} scripts in your style…`);
console.log(`Sent to your Drafts…`);
console.log(`Next post ${nextPostingTime(new Date(), config.postingTimes)}. ${autopilotNote}`);
for (const d of newDrafts) {
  console.log(`  - ${d.title} (${d.page}, ${d.score}x, ${d.durationS}s)`);
}
