// Reddit example collector — EXAMPLE data only, clearly labelled.
// Reads data/seed-reddit.json: plausible finance- and fitness-
// community discussion topics, written for this project. NOT live Reddit data
// — no API, no fetching, no real posts, threads or upvote counts.
// Same shape as the fixture collector, so scoring, drafts and the UI
// treat it identically; every page and reel carries source
// "reddit-example" and example: true. Handles are @-prefixed labels
// for the example communities, matching the app's page model.
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { loadSeedPages } from "./seed.js";

const seedFile = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "data", "seed-reddit.json");

export const source = "reddit-example";

export async function collect() {
  return loadSeedPages(seedFile, source);
}
