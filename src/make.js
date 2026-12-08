#!/usr/bin/env node
// Muse make — the full daily flow, the way Katran's /katran:make does
// it: pick ideas → write scripts in each page's style (brain) → attach
// the caption plan → send to Drafts → print a run summary.
//
// Thin CLI wrapper: the flow itself lives in src/make-flow.js and is
// shared with the server's scheduler, so the terminal and the server
// can never drift apart. Wording says Muse throughout. Nothing posts
// here: drafts wait for your OK unless autopilot is ON, in which case
// the next draft is approved for the next posting time (explicit step
// — the server's scheduler does the same at posting times).
import { config } from "./config.js";
import { loadState, saveState } from "./store.js";
import { loadBrains } from "./brain.js";
import { runMake } from "./make-flow.js";

// Re-exported so tests (and anything else) can assert the CLI uses the
// shared flow instead of its own copy.
export { runMake };

const state = loadState();
const brains = loadBrains();
const result = await runMake(state, config, brains);
saveState(state);

console.log(`Muse make — ${result.date}`);
console.log(`Picked ${result.picked} ideas…`);
console.log(`Wrote ${result.newDrafts.length} scripts in your style…`);
if (result.repaired?.length) {
  console.log(`Regenerated script + caption plan for ${result.repaired.length} stale draft(s):`);
  for (const r of result.repaired) {
    console.log(`  - ${r.title} (was missing: ${r.missing.join(", ")}; ${r.captionLines} caption lines)`);
  }
}
console.log(`Sent to your Drafts…`);
console.log(`Next post ${result.nextPost}. ${result.autopilotNote}`);
for (const d of result.newDrafts) {
  console.log(`  - ${d.title} (${d.page}, ${d.score}x, ${d.durationS}s)`);
}
