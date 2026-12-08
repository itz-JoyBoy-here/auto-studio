// Niches — one page, one niche, one set of channels.
//
// The bug this pins (2026-12-08, user report): the Dashboard's
// per-page list was all finance, because every example page was a
// finance page and the app had no niche concept at all. These tests
// pin the model in src/niches.js: a page belongs to one niche, a
// pick's niche is its source page's niche, a draft inherits it, a
// cross-post goes to that niche's channels, and connections are per
// (platform, niche) — pausing Finance never blocks Tech.
import test from "node:test";
import assert from "node:assert/strict";
import { config } from "../src/config.js";
import { defaultBrains } from "../src/brain.js";
import { runDailyPick } from "../src/picks.js";
import {
  NICHES,
  nicheForPage,
  nicheLabel,
  channelsForNiche,
  channelFor,
  goesToText,
  pagesForNiche,
  nichesSummary,
} from "../src/niches.js";
import {
  addConnection,
  pauseConnection,
  postablePlatforms,
  postablePlatformsForNiche,
  connectionFor,
} from "../src/connections.js";
import { createCrossPostsForDraft } from "../src/crosspost.js";
import { applyDraftDecision } from "../src/autopilot.js";

const atNoon = new Date(2026, 11, 8, 12, 0);

// --- Registry ---

test("niches registry: Finance, Tech, Fitness plus a General fallback", () => {
  assert.deepEqual(NICHES.map((n) => n.id), ["finance", "tech", "fitness", "general"]);
  for (const n of NICHES) {
    assert.ok(n.label && n.blurb, `${n.id} has a label and a blurb`);
  }
});

test("every example page maps to a niche; an unmapped page falls back to General, never blank", () => {
  assert.equal(nicheForPage("@financewala"), "finance");
  assert.equal(nicheForPage("@moneymind"), "finance");
  assert.equal(nicheForPage("@wealthwisdom"), "finance");
  assert.equal(nicheForPage("@techbytes"), "tech");
  assert.equal(nicheForPage("@fitfuel"), "fitness");
  assert.equal(nicheForPage("@reddit-fitness"), "fitness");
  assert.equal(nicheForPage("@some-new-page"), "general");
  assert.equal(nicheForPage(""), "general");
  assert.equal(nicheForPage(null), "general");
  assert.equal(nicheLabel("tech"), "Tech");
  assert.equal(nicheLabel("nope"), "General");
  assert.deepEqual(pagesForNiche("tech"), ["@techbytes", "@gadgetguru", "@ai-daily"]);
});

test("each niche has one Instagram account and one YouTube channel as its destination", () => {
  for (const niche of ["finance", "tech", "fitness"]) {
    const channels = channelsForNiche(niche);
    assert.ok(channels.instagram.startsWith("@"), `${niche} Instagram is a handle`);
    assert.ok(channels.youtube.length > 0, `${niche} YouTube channel is named`);
  }
  // Destinations differ per niche — a finance reel never goes to the tech channel.
  assert.notEqual(channelsForNiche("finance").instagram, channelsForNiche("tech").instagram);
  assert.notEqual(channelsForNiche("finance").youtube, channelsForNiche("tech").youtube);
  assert.notEqual(channelsForNiche("tech").instagram, channelsForNiche("fitness").instagram);
  assert.equal(channelFor("fitness", "youtube"), "iTz Fitness Shorts");
  assert.equal(channelFor("finance", "instagram"), "@itz.finance");
  assert.equal(channelFor("finance", "tiktok"), null);
  assert.match(goesToText("tech"), /Tech → @itz\.tech \(Instagram\) \+ iTz Tech Shorts \(YouTube\)/);
});

// --- Per-niche picks ---

test("daily run picks per niche: every niche gets its own top picks, drafts carry the niche", async () => {
  const state = { picks: [], drafts: [], approvalsInRow: 0, autopilot: false, lastRunAt: null };
  const { picks, newDrafts } = await runDailyPick(state, config, defaultBrains());
  // 3 niches x picksPerDay 3 = 9 drafts; no niche crowds out another.
  assert.equal(newDrafts.length, 9, "3 picks per niche, 3 niches");
  const byNiche = {};
  for (const d of newDrafts) {
    byNiche[d.niche] = (byNiche[d.niche] ?? 0) + 1;
    assert.equal(d.niche, nicheForPage(d.page), `draft ${d.id} niche follows its page`);
    const pick = picks.find((p) => p.id === d.pickId);
    assert.equal(d.niche, pick.niche, "draft niche matches its pick");
  }
  assert.deepEqual(byNiche, { finance: 3, tech: 3, fitness: 3 });
  assert.ok(picks.every((p) => p.niche), "every pick has a niche");
  const pickedNiches = [...new Set(picks.filter((p) => p.status === "picked").map((p) => p.niche))].sort();
  assert.deepEqual(pickedNiches, ["finance", "fitness", "tech"]);
  // Tech and Fitness actually appear — the old all-finance dashboard is gone.
  assert.ok(picks.some((p) => p.niche === "tech" && p.status === "picked"));
  assert.ok(picks.some((p) => p.niche === "fitness" && p.status === "picked"));
});

// --- Cross-post destinations ---

test("a cross-post goes to its draft's niche channels, never another niche's", async () => {
  const state = { picks: [], drafts: [], approvalsInRow: 0, autopilot: false, lastRunAt: null, posted: [] };
  await runDailyPick(state, config, defaultBrains());
  const techDraft = state.drafts.find((d) => d.niche === "tech");
  assert.ok(techDraft, "a tech draft exists");
  applyDraftDecision(techDraft, "post-now", config.postingTimes, atNoon);
  const records = createCrossPostsForDraft(state, techDraft, { scheduledFor: null, connections: [] });
  assert.equal(records.length, 2);
  for (const r of records) {
    assert.equal(r.niche, "tech");
    assert.equal(r.channel, channelsForNiche("tech")[r.platform]);
  }
  assert.equal(records.find((r) => r.platform === "instagram").channel, "@itz.tech");
  assert.equal(records.find((r) => r.platform === "youtube").channel, "iTz Tech Shorts");
});

test("pausing Finance Instagram skips finance cross-posts but not tech ones", async () => {
  const state = { picks: [], drafts: [], approvalsInRow: 0, autopilot: false, lastRunAt: null, posted: [] };
  await runDailyPick(state, config, defaultBrains());
  const { list } = addConnection([], { platform: "instagram", niche: "finance", accountName: "@itz.finance" });
  pauseConnection(list, "conn-instagram-finance");
  assert.deepEqual(postablePlatformsForNiche(list, "finance"), ["youtube"]);
  assert.deepEqual(postablePlatformsForNiche(list, "tech"), ["instagram", "youtube"]);

  const financeDraft = state.drafts.find((d) => d.niche === "finance");
  applyDraftDecision(financeDraft, "post-now", config.postingTimes, atNoon);
  const financeRecords = createCrossPostsForDraft(state, financeDraft, { scheduledFor: null, connections: list });
  assert.equal(financeRecords.find((r) => r.platform === "instagram").status, "skipped");
  assert.match(financeRecords.find((r) => r.platform === "instagram").reason, /paused/);
  assert.match(financeRecords.find((r) => r.platform === "instagram").reason, /Finance/);

  const techDraft = state.drafts.find((d) => d.niche === "tech");
  applyDraftDecision(techDraft, "post-now", config.postingTimes, atNoon);
  const techRecords = createCrossPostsForDraft(state, techDraft, { scheduledFor: null, connections: list });
  assert.equal(techRecords.find((r) => r.platform === "instagram").status, "simulated-posted");
});

// --- Connections per (platform, niche) ---

test("connections are one per (platform, niche): same platform in another niche is allowed", () => {
  const { list } = addConnection([], { platform: "instagram", niche: "finance", accountName: "@itz.finance" });
  assert.equal(list[0].id, "conn-instagram-finance");
  assert.equal(list[0].niche, "finance");
  const dup = addConnection(list, { platform: "instagram", niche: "finance", accountName: "@other" });
  assert.equal(dup.ok, false, "same platform + same niche is a duplicate");
  const other = addConnection(list, { platform: "instagram", niche: "tech", accountName: "@itz.tech" });
  assert.equal(other.ok, true, "same platform in another niche is a different channel");
  assert.equal(other.list.length, 2);
  assert.equal(connectionFor(other.list, "instagram", "tech").accountName, "@itz.tech");
  assert.equal(connectionFor(other.list, "instagram", "fitness"), null);
});

test("a connection without a niche files under General, never blank", () => {
  const { list } = addConnection([], { platform: "youtube", accountName: "Chan" });
  assert.equal(list[0].niche, "general");
  assert.equal(list[0].id, "conn-youtube-general");
  // The global postable check still works: one paused record blocks
  // the platform only when no connected record exists anywhere.
  assert.deepEqual(postablePlatforms(list), ["instagram", "youtube"]);
  pauseConnection(list, "conn-youtube-general");
  assert.deepEqual(postablePlatforms(list), ["instagram"]);
});

// --- Niches summary ---

test("nichesSummary counts picks and drafts per niche from state", async () => {
  const state = { picks: [], drafts: [], approvalsInRow: 0, autopilot: false, lastRunAt: null };
  await runDailyPick(state, config, defaultBrains());
  const summary = nichesSummary(state);
  assert.deepEqual(summary.map((n) => n.id), ["finance", "tech", "fitness", "general"]);
  const finance = summary.find((n) => n.id === "finance");
  assert.equal(finance.picked, 3);
  assert.equal(finance.drafts, 3);
  assert.deepEqual(finance.channels, channelsForNiche("finance"));
  assert.ok(finance.pages.includes("@financewala"));
  const tech = summary.find((n) => n.id === "tech");
  assert.equal(tech.picked, 3);
  assert.equal(tech.drafts, 3);
  const general = summary.find((n) => n.id === "general");
  assert.equal(general.picks, 0, "nothing files under General on a fresh multi-niche run");
});
