// The daily run: collect → score → pick → draft.
// Knows the workflow, not the details: scoring lives in scoring.js,
// sources live in collectors/, persistence lives in store.js, style
// lives in brain.js, caption timing lives in captions.js.
import { pickReels } from "./scoring.js";
import { getCollector } from "./collectors/index.js";
import { loadBrains, getPageBrain, writeScript } from "./brain.js";
import { ensureHookFirstPlan } from "./captions.js";
import { addHistory } from "./lifecycle.js";

export async function runDailyPick(state, cfg, brains = loadBrains()) {
  const collector = getCollector(cfg.collector);
  // The configured source list is passed through: the "multi"
  // collector merges exactly these names (and falls back to its own
  // defaults when the list is absent); single collectors ignore the
  // argument and collect their one source.
  const pages = await collector.collect(cfg.collectors);
  // Each collected page stamps its source (and example: true) on
  // itself and its reels; scoring does not know about sources, so
  // the source is re-attached here from the collected pages, keyed
  // by the pick id scoring builds ("<handle>:<reel id>"). Every
  // source is scored by the same rule (see src/scoring.js) — the
  // pipeline never favours one source over another.
  const sourceByPickId = new Map();
  const exampleByPickId = new Map();
  for (const page of pages) {
    for (const reel of page.reels ?? []) {
      sourceByPickId.set(`${page.handle}:${reel.id}`, page.source ?? reel.source ?? cfg.collector);
      exampleByPickId.set(`${page.handle}:${reel.id}`, page.example ?? reel.example ?? true);
    }
  }
  const results = pickReels(pages, {
    threshold: cfg.pickThreshold,
    limit: cfg.picksPerDay,
  }).map((r) => ({
    ...r,
    source: sourceByPickId.get(r.id) ?? cfg.collector,
    example: exampleByPickId.get(r.id) ?? true,
  }));

  const now = new Date().toISOString();
  // Don't re-draft a pick we already drafted — same source, same day run.
  // Guarded two ways: by pickId (the normal case) AND by draft id
  // (defensive — a pick set that listed the same pick twice, or two
  // overlapping runs merged into one state, must never yield two
  // drafts with one id). Both sets are updated as this run creates
  // drafts, so a duplicate inside one run is skipped too.
  const draftedIds = new Set(state.drafts.map((d) => d.pickId));
  const draftIds = new Set(state.drafts.map((d) => d.id));
  const newDrafts = [];
  for (const pick of results.filter((r) => r.status === "picked")) {
    if (draftedIds.has(pick.id)) continue;
    if (draftIds.has(`draft-${pick.id}`)) continue;
    draftedIds.add(pick.id);
    draftIds.add(`draft-${pick.id}`);
    // Script in the page's style (brain) + the shared guidelines, and
    // a word-timed caption plan for the script. src/render.js can burn
    // that plan into a real MP4 — onto a generated demo background,
    // not real footage (this project has no source video yet).
    // The caption plan is built through ensureHookFirstPlan, so it
    // always opens with the hook inside the first 6 seconds (the
    // designer brain's guideline — see src/captions.js).
    const pageBrain = getPageBrain(brains, pick.page);
    const script = writeScript(pick, pageBrain, brains.designer);
    const draft = {
      id: `draft-${pick.id}`,
      pickId: pick.id,
      page: pick.page,
      source: pick.source,
      example: pick.example,
      title: pick.title,
      shape: pick.format,
      durationS: pick.durationS,
      hook: pick.hook,
      score: pick.score,
      script: script.text,
      beats: script.beats,
      style: script.style,
      captions: ensureHookFirstPlan({ hook: pick.hook, text: script.text }, pick.durationS),
      status: "waiting",
      createdAt: now,
    };
    // Lifecycle audit trail starts at creation (Katran's privacy
    // policy: drafts and what happened to each one, to avoid posting
    // twice — see src/lifecycle.js).
    addHistory(draft, "created", `Draft created from pick ${pick.id} (${pick.score}x).`);
    newDrafts.push(draft);
  }

  state.picks = results.map((r) => ({ ...r, createdAt: now }));
  state.drafts = [...state.drafts, ...newDrafts];
  state.lastRunAt = now;
  return { picks: state.picks, newDrafts };
}
