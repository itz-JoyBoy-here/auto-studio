// The daily run: collect → score → pick → draft.
// Knows the workflow, not the details: scoring lives in scoring.js,
// sources live in collectors/, persistence lives in store.js, style
// lives in brain.js, caption timing lives in captions.js.
import { pickReels } from "./scoring.js";
import { getCollector } from "./collectors/index.js";
import { loadBrains, getPageBrain, writeScript } from "./brain.js";
import { buildCaptionPlan } from "./captions.js";

export async function runDailyPick(state, cfg, brains = loadBrains()) {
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
    // Script in the page's style (brain) + the shared guidelines, and
    // a word-timed caption plan for the script. src/render.js can burn
    // that plan into a real MP4 — onto a generated demo background,
    // not real footage (this project has no source video yet).
    const pageBrain = getPageBrain(brains, pick.page);
    const script = writeScript(pick, pageBrain, brains.designer);
    newDrafts.push({
      id: `draft-${pick.id}`,
      pickId: pick.id,
      page: pick.page,
      title: pick.title,
      shape: pick.format,
      durationS: pick.durationS,
      hook: pick.hook,
      score: pick.score,
      script: script.text,
      beats: script.beats,
      style: script.style,
      captions: buildCaptionPlan({ hook: pick.hook, text: script.text }, pick.durationS),
      status: "waiting",
      createdAt: now,
    });
  }

  state.picks = results.map((r) => ({ ...r, createdAt: now }));
  state.drafts = [...state.drafts, ...newDrafts];
  state.lastRunAt = now;
  return { picks: state.picks, newDrafts };
}
