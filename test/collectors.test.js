import test from "node:test";
import assert from "node:assert/strict";
import { collectors, getCollector } from "../src/collectors/index.js";
import { collect as collectMulti, ALL_EXAMPLE_COLLECTORS } from "../src/collectors/multi.js";
import { pickReels } from "../src/scoring.js";
import { runDailyPick } from "../src/picks.js";
import { defaultBrains } from "../src/brain.js";
import { config } from "../src/config.js";

const ALL_SOURCES = ["fixture", "youtube-example", "news-example", "reddit-example"];
const ALL_SOURCES_SORTED = [...ALL_SOURCES].sort();

// --- Registry ---

test("registry lists all five collectors, including multi", () => {
  assert.deepEqual(Object.keys(collectors).sort(), ["fixture", "multi", "news-example", "reddit-example", "youtube-example"]);
  assert.deepEqual(ALL_EXAMPLE_COLLECTORS, ALL_SOURCES);
  assert.equal(getCollector("fixture"), collectors.fixture);
  assert.throws(() => getCollector("no-such-source"), /Unknown collector: no-such-source/);
});

// --- Each example collector ---

for (const source of ALL_SOURCES) {
  test(`${source} collector returns its pages, stamped with its source and example: true`, async () => {
    const pages = await getCollector(source).collect();
    assert.ok(pages.length >= 2, "at least two pages per source");
    for (const page of pages) {
      assert.equal(page.source, source);
      assert.equal(page.example, true);
      assert.ok(page.handle.startsWith("@"), "page handle is a @ handle, like the app's page model");
      assert.ok(Array.isArray(page.recentViews) && page.recentViews.length > 0);
      assert.ok(Array.isArray(page.reels) && page.reels.length > 0);
      for (const reel of page.reels) {
        assert.equal(reel.source, source);
        assert.equal(reel.example, true);
        assert.ok(reel.id && reel.title && reel.hook && reel.format && reel.durationS > 0);
      }
    }
  });
}

// --- Multi collector ---

test("multi merges every configured source, keeping each page's source", async () => {
  const pages = await collectMulti();
  const sources = [...new Set(pages.map((p) => p.source))].sort();
  assert.deepEqual(sources, ALL_SOURCES_SORTED);
  assert.equal(pages.length, 12, "fixture 4 + youtube 3 + news 2 + reddit 3 pages");
  assert.ok(pages.every((p) => p.example === true));
});

test("multi with an explicit list merges just those sources", async () => {
  const pages = await collectMulti(["fixture", "news-example"]);
  assert.deepEqual([...new Set(pages.map((p) => p.source))].sort(), ["fixture", "news-example"]);
  assert.equal(pages.length, 6);
});

test("multi throws on an unknown member collector", async () => {
  await assert.rejects(() => collectMulti(["fixture", "nope"]), /Unknown collector: nope/);
});

// --- Scoring treats all sources identically ---

test("scoring picks across sources with the same threshold — no source is favoured", async () => {
  const pages = await collectMulti();
  const results = pickReels(pages, { threshold: 3.0, limit: 20 });
  const picked = results.filter((r) => r.status === "picked");
  assert.ok(picked.length > 3, "more than the daily limit picks when the limit is lifted");
  const pickedSources = [...new Set(picked.map((r) => pages.find((p) => p.handle === r.page)?.source))].sort();
  assert.deepEqual(pickedSources, ALL_SOURCES_SORTED, "every source has at least one pick at 3.0x");
  // Every pick, whatever its source, was scored the same way.
  for (const r of picked) {
    assert.ok(r.score >= 3.0);
    assert.match(r.why, /x the usual views for /);
  }
  const skipped = results.filter((r) => r.status === "skipped");
  assert.ok(skipped.length > 0);
  assert.ok(skipped.every((r) => r.score < 3.0));
});

// --- Daily run: picks and drafts record their source ---

test("daily run: picks carry source + page from multiple sources, drafts record their source", async () => {
  const state = { picks: [], drafts: [], approvalsInRow: 0, autopilot: false, lastRunAt: null };
  const { picks, newDrafts } = await runDailyPick(state, config, defaultBrains());
  // picksPerDay caps drafts at 3 PER NICHE (see src/niches.js): 3
  // niches x 3 = 9 drafts, so no niche crowds out another.
  assert.equal(newDrafts.length, 9, "picksPerDay caps drafts at 3 per niche");
  const perNiche = {};
  for (const d of newDrafts) perNiche[d.niche] = (perNiche[d.niche] ?? 0) + 1;
  assert.deepEqual(perNiche, { finance: 3, tech: 3, fitness: 3 });

  const pickSources = [...new Set(picks.map((p) => p.source))].sort();
  assert.ok(pickSources.length >= 3, `picks span sources, got: ${pickSources.join(", ")}`);
  assert.ok(picks.every((p) => p.example === true), "every pick is labelled example");
  assert.ok(picks.every((p) => p.page && p.source), "every pick has a page and a source");

  // Each draft records the source of the pick it came from.
  for (const d of newDrafts) {
    const pick = picks.find((p) => p.id === d.pickId);
    assert.ok(pick, `draft ${d.id} has a matching pick`);
    assert.equal(d.source, pick.source);
    assert.equal(d.page, pick.page);
    assert.equal(d.example, true);
  }
  // The multi-source run actually drafts from more than one source.
  const draftSources = [...new Set(newDrafts.map((d) => d.source))];
  assert.ok(draftSources.length >= 2, `drafts span sources, got: ${draftSources.join(", ")}`);
  assert.ok(draftSources.includes("youtube-example"), "a YouTube-example pick becomes a draft");
});

test("backwards compatible: a single collector in config runs only that source", async () => {
  const state = { picks: [], drafts: [], approvalsInRow: 0, autopilot: false, lastRunAt: null };
  const { picks, newDrafts } = await runDailyPick(state, { ...config, collector: "fixture" }, defaultBrains());
  assert.ok(picks.length > 0);
  assert.ok(picks.every((p) => p.source === "fixture"));
  assert.ok(newDrafts.every((d) => d.source === "fixture"));
  // Fixture-only run still picks per niche: finance 3 + tech 2 + fitness 2.
  assert.equal(newDrafts.length, 7);
});

test("multi without a collectors list falls back to all example collectors", async () => {
  const { collector, collectors: _list, ...rest } = config;
  const state = { picks: [], drafts: [], approvalsInRow: 0, autopilot: false, lastRunAt: null };
  // cfg.collectors is absent here, so the multi collector falls back
  // to the configured list in config.js — same four sources.
  const { picks } = await runDailyPick(state, { ...rest, collector: "multi" }, defaultBrains());
  assert.deepEqual([...new Set(picks.map((p) => p.source))].sort(), ALL_SOURCES_SORTED);
});

test("multi honours a shorter collectors list from config", async () => {
  const state = { picks: [], drafts: [], approvalsInRow: 0, autopilot: false, lastRunAt: null };
  const { picks } = await runDailyPick(
    state,
    { ...config, collector: "multi", collectors: ["fixture", "reddit-example"] },
    defaultBrains(),
  );
  assert.deepEqual([...new Set(picks.map((p) => p.source))].sort(), ["fixture", "reddit-example"]);
});
