// Fixture collector — example data only, clearly labelled in the UI.
// A collector's only contract: async collect() returns pages:
//   [{ handle, recentViews: [n, ...], reels: [{ id, title, format,
//      durationS, hook, views }] }]
// To add a real source, write a module with the same shape and register
// it in index.js. Scoring, drafts and the UI never know which collector
// ran.
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const seedFile = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "data", "seed-reels.json");

export async function collect() {
  return JSON.parse(readFileSync(seedFile, "utf8")).pages;
}
