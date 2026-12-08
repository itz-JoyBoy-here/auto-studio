// YouTube example collector — EXAMPLE data only, clearly labelled.
// Reads data/seed-youtube.json: plausible finance- and tech-niche
// Shorts topics, written for this project. NOT live YouTube data — no API,
// no fetching, no real channels, views or videos. Same shape as the
// fixture collector, so scoring, drafts and the UI treat it
// identically; every page and reel carries source "youtube-example"
// and example: true.
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { loadSeedPages } from "./seed.js";

const seedFile = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "data", "seed-youtube.json");

export const source = "youtube-example";

export async function collect() {
  return loadSeedPages(seedFile, source);
}
