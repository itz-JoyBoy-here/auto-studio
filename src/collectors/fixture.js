// Fixture collector — example data only, clearly labelled in the UI.
// A collector's only contract: async collect() returns pages:
//   [{ handle, recentViews: [n, ...], reels: [{ id, title, format,
//      durationS, hook, views }] }]
// To add a real source, write a module with the same shape and register
// it in index.js. Scoring, drafts and the UI never know which collector
// ran — except for the `source` stamped on every page and reel, which
// the pick pipeline records on each pick and draft.
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const seedFile = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "data", "seed-reels.json");

export const source = "fixture";

export async function collect() {
  const data = JSON.parse(readFileSync(seedFile, "utf8"));
  return (data.pages ?? []).map((page) => ({
    ...page,
    source,
    example: true,
    reels: (page.reels ?? []).map((reel) => ({ ...reel, source, example: true })),
  }));
}
