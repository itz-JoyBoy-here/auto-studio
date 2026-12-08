// Shared loader for the example seed collectors. Reads a seed JSON
// file ({ pages: [{ handle, recentViews, reels: [...] }] }) and
// stamps every page and reel with its source name and example: true,
// so nothing downstream can mistake example items for real posts.
// The collector contract (see src/collectors/fixture.js) is
// unchanged: collect() returns pages.
import { readFileSync } from "node:fs";

export function loadSeedPages(seedFile, source) {
  const data = JSON.parse(readFileSync(seedFile, "utf8"));
  return (data.pages ?? []).map((page) => ({
    ...page,
    source: page.source ?? source,
    example: true,
    reels: (page.reels ?? []).map((reel) => ({ ...reel, source: page.source ?? source, example: true })),
  }));
}
