// News example collector — EXAMPLE data only, clearly labelled.
// Reads data/seed-news.json: plausible money-news topics, written
// for this project. NOT live news data — no API, no fetching, no
// real articles, headlines or read counts. Same shape as the fixture
// collector, so scoring, drafts and the UI treat it identically;
// every page and reel carries source "news-example" and example: true.
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { loadSeedPages } from "./seed.js";

const seedFile = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "data", "seed-news.json");

export const source = "news-example";

export async function collect() {
  return loadSeedPages(seedFile, source);
}
