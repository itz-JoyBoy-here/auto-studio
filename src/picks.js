// The daily run: collect → score → pick → draft.
// Knows the workflow, not the details: scoring lives in scoring.js,
// sources live in collectors/, persistence lives in store.js.
import { pickReels } from "./scoring.js";
import { getCollector } from "./collectors/index.js";

export async function runDailyPick(state, cfg) {
  const collector = getCollector(cfg.collector);
  const pages = await collector.collect();
  const results = pickReels(pages, {
    threshold: cfg.pickThreshold,
    limit: cfg.picksPerDay,
  });

  const now = new Date().toISOString();
  // Don't re-draft a pick we already drafted — same source, same day run.
  const draftedIds = new Set(state.drafts.map((d) => d.pickId));
  const newDrafts = [];
  for (const pick of results.filter((r) => r.status === "picked")) {
    if (draftedIds.has(pick.id)) continue;
    newDrafts.push({
      id: `draft-${pick.id}`,
      pickId: pick.id,
      title: pick.title,
      shape: pick.format,
      durationS: pick.durationS,
      hook: pick.hook,
      score: pick.score,
      status: "waiting",
      createdAt: now,
    });
  }

  state.picks = results.map((r) => ({ ...r, createdAt: now }));
  state.drafts = [...state.drafts, ...newDrafts];
  state.lastRunAt = now;
  return { picks: state.picks, newDrafts };
}
