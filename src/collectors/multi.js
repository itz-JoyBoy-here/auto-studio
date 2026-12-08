// Multi collector — merges the pages of several named collectors
// into one list, so one daily run can research several sources at
// once. Each page keeps its own `source` (stamped by its collector),
// so scoring treats every source identically and each pick/draft
// records where it came from.
//
// collect(names?) — with no argument it merges config.collectors
// (the configured source list); pass an explicit list of collector
// names to merge just those. A name that is not registered throws,
// the same as getCollector does for an unknown single collector.
import { config } from "../config.js";
import { getCollector } from "./index.js";

// Every example collector, in registry order — the fallback when
// config.collectors is not set (backwards compatibility for a
// config written before the collectors list existed).
export const ALL_EXAMPLE_COLLECTORS = ["fixture", "youtube-example", "news-example", "reddit-example"];

export const source = "multi";

export async function collect(names) {
  const list = names ?? config.collectors ?? ALL_EXAMPLE_COLLECTORS;
  const pages = [];
  for (const name of list) {
    const collector = getCollector(name);
    pages.push(...(await collector.collect()));
  }
  return pages;
}
