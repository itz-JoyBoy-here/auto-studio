// Collector registry — the single place that knows which sources exist.
// Add a source: import its module, add one line here. Nothing else changes.
import * as fixture from "./fixture.js";

export const collectors = {
  fixture,
};

export function getCollector(name) {
  const collector = collectors[name];
  if (!collector) throw new Error(`Unknown collector: ${name}`);
  return collector;
}
