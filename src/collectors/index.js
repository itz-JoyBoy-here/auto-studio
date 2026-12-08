// Collector registry — the single place that knows which sources exist.
// Add a source: import its module, add one line here. Nothing else changes.
//
// Sources, and what they are:
//   fixture         — the original Instagram-niche example pages
//                     (data/seed-reels.json).
//   youtube-example — example YouTube Shorts topics (data/seed-youtube.json).
//   news-example    — example money-news topics (data/seed-news.json).
//   reddit-example  — example finance- and fitness-community topics (data/seed-reddit.json).
//   multi           — merges the collectors in config.collectors
//                     (src/collectors/multi.js).
// Every example collector reads only a labelled example seed file —
// no live fetching anywhere. Each page and reel it returns carries
// its `source` name and example: true.
import * as fixture from "./fixture.js";
import * as youtubeExample from "./youtube-example.js";
import * as newsExample from "./news-example.js";
import * as redditExample from "./reddit-example.js";
import * as multi from "./multi.js";

export const collectors = {
  fixture,
  "youtube-example": youtubeExample,
  "news-example": newsExample,
  "reddit-example": redditExample,
  multi,
};

export function getCollector(name) {
  const collector = collectors[name];
  if (!collector) throw new Error(`Unknown collector: ${name}`);
  return collector;
}
