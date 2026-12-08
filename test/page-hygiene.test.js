// Page-hygiene regressions — the defects the 2026-12-08 live E2E
// found on the user's machine: a Drafts filter offering "undefined",
// a Dashboard "unknown" page, a blank brain heading, duplicated
// learned notes, no source on any pick, and only the 6 old fixture
// picks instead of the 29 multi-source ones.
//
// Every fix here has a regression test: never learn into a phantom
// "" brain, boot repair re-attributes page-less drafts and drops
// the phantom brain, the UI never shows undefined/unknown pages,
// picks show their source, and legacy picks refresh on boot.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  defaultBrains,
  learnFromOutcome,
  applyOutcomeToBrains,
} from "../src/brain.js";
import {
  pageFromDraftId,
  resolveDraftPage,
  repairPageHygiene,
  regenerateDraft,
} from "../src/draft-repair.js";
import { buildDashboard } from "../src/dashboard.js";
import { runDailyPick } from "../src/picks.js";
import { runMake } from "../src/make-flow.js";
import {
  picksNeedRefresh,
  maybeRefreshLegacyPicks,
} from "../src/scheduler.js";
import { getCollector } from "../src/collectors/index.js";
import { pickReels } from "../src/scoring.js";
import { config } from "../src/config.js";

const root = dirname(fileURLToPath(import.meta.url));
const appJs = readFileSync(join(root, "..", "public", "app.js"), "utf8");
const dashboardSrc = readFileSync(join(root, "..", "src", "dashboard.js"), "utf8");
const serverSrc = readFileSync(join(root, "..", "src", "server.js"), "utf8");
const brainsFile = join(root, "..", "data", "brains.json");
const ALL_SOURCES = ["fixture", "news-example", "reddit-example", "youtube-example"];

// The legacy state exactly as the user's machine had it: the 6
// fixture-only picks (no `source` field — pickReels never stamped
// one) from before the multi collector existed.
async function legacyPicks() {
  const pages = await getCollector("fixture").collect();
  return pickReels(pages, { threshold: config.pickThreshold, limit: config.picksPerDay });
}

function freshState(overrides = {}) {
  return {
    picks: [],
    drafts: [],
    approvalsInRow: 0,
    autopilot: false,
    lastRunAt: null,
    scheduler: { lastPickDate: null, handledPosts: {} },
    ...overrides,
  };
}

function pageLessDraft(overrides = {}) {
  return {
    id: "draft-@moneymind:emisip",
    pickId: "@moneymind:emisip",
    title: "EMI vs SIP",
    hook: "Five minutes of maths, years of difference.",
    shape: "Explainer",
    durationS: 30,
    score: 3.3,
    status: "approved",
    history: [
      { event: "created", at: "2026-12-08T06:00:00.000Z" },
      { event: "approved", at: "2026-12-08T13:05:00.000Z" },
    ],
    ...overrides,
  };
}

// --- Fix 1: never create a phantom brain ---

test("learnFromOutcome: a page-less draft is skipped, never learned into a phantom brain", () => {
  const brains = defaultBrains();
  const result = learnFromOutcome(brains, pageLessDraft(), { decision: "approved", date: "2026-12-08" });
  assert.deepEqual(result, { applied: false, reason: "no page — cannot attribute outcome" });
  assert.equal(Object.hasOwn(brains.pages, ""), false, "no brains.pages[''] entry");
  assert.equal(brains.learnedDraftIds.includes("draft-@moneymind:emisip"), false, "draft left unmarked so a later repair can attribute it");
});

test("learnFromOutcome: a page-less draft learns into its pick's page when the caller resolves it", () => {
  const brains = defaultBrains();
  const result = learnFromOutcome(
    brains,
    pageLessDraft(),
    { decision: "approved", score: 3.3, date: "2026-12-08" },
    "@moneymind",
  );
  assert.equal(result.applied, true);
  assert.equal(Object.hasOwn(brains.pages, ""), false);
  assert.ok(brains.pages["@moneymind"].hooksThatWorked.includes("Five minutes of maths, years of difference."));
  assert.ok(brains.pages["@moneymind"].learned.includes(result.note));
});

test("learnFromOutcome: draft.style.page is the last resort before skipping", () => {
  const brains = defaultBrains();
  const d = pageLessDraft({ style: { page: "@moneymind", tone: "Quick maths." } });
  const result = learnFromOutcome(brains, d, { decision: "rejected", date: "2026-12-08" });
  assert.equal(result.applied, true);
  assert.ok(brains.pages["@moneymind"].rejectedTopics.includes("EMI vs SIP"));
});

test("applyOutcomeToBrains: a page-less draft is learned from its pick's page, skipped when the pick is gone too", () => {
  const brains = defaultBrains();
  const withPick = freshState({
    picks: [{ id: "@moneymind:emisip", page: "@moneymind", score: 3.3 }],
    drafts: [pageLessDraft()],
  });
  const first = applyOutcomeToBrains(withPick, brains);
  assert.deepEqual(first.learned, ["draft-@moneymind:emisip"]);
  assert.equal(Object.hasOwn(brains.pages, ""), false);
  assert.ok(brains.pages["@moneymind"].learned.length >= 1);

  const orphan = freshState({ picks: [], drafts: [pageLessDraft({ id: "draft-orphan", pickId: "gone" })] });
  const second = applyOutcomeToBrains(orphan, brains);
  assert.deepEqual(second, { learned: [], notes: [] });
  assert.equal(Object.hasOwn(brains.pages, ""), false, "still no phantom brain");
});

// --- Fix 2: boot repair for bad data ---

test("pageFromDraftId / resolveDraftPage: the handle embedded in the draft id is the last resort", () => {
  assert.equal(pageFromDraftId("draft-@moneymind:emisip"), "@moneymind");
  assert.equal(pageFromDraftId("draft-orphan"), "");
  assert.equal(pageFromDraftId(""), "");
  assert.equal(pageFromDraftId(null), "");

  const picksById = new Map([["@moneymind:emisip", { id: "@moneymind:emisip", page: "@moneymind" }]]);
  // Pick wins over the id; style wins over the id; id wins over nothing.
  assert.equal(resolveDraftPage({ page: "@financewala", pickId: "@moneymind:emisip", id: "draft-@moneymind:emisip" }, picksById), "@financewala");
  assert.equal(resolveDraftPage({ pickId: "@moneymind:emisip", id: "draft-@moneymind:emisip" }, picksById), "@moneymind");
  assert.equal(resolveDraftPage({ pickId: "gone", style: { page: "@moneymind" }, id: "draft-@moneymind:emisip" }, picksById), "@moneymind");
  assert.equal(resolveDraftPage({ pickId: "gone", id: "draft-@moneymind:emisip" }, picksById), "@moneymind");
  assert.equal(resolveDraftPage({ pickId: "gone", id: "draft-orphan" }, picksById), "");
});

test("repairPageHygiene: assigns pages from pick, style and id, fixes style.page, and backfills source", () => {
  const state = freshState({
    picks: [
      { id: "@moneymind:emisip", page: "@moneymind", score: 3.3, source: "fixture" },
      { id: "@financewala:salary", page: "@financewala", score: 5.2, source: "fixture" },
    ],
    drafts: [
      pageLessDraft({ id: "draft-@moneymind:emisip", status: "waiting", history: [{ event: "created", at: "2026-12-08T06:00:00.000Z" }] }), // from pick
      pageLessDraft({ id: "draft-@financewala:salary", pickId: "@financewala:salary", style: { page: "@financewala" }, status: "waiting", history: [{ event: "created", at: "2026-12-08T06:00:00.000Z" }] }), // from style
      pageLessDraft({ id: "draft-@wealthwisdom:x", pickId: "gone", status: "waiting", history: [{ event: "created", at: "2026-12-08T06:00:00.000Z" }] }), // from id
      pageLessDraft({ id: "draft-orphan", pickId: "gone", status: "waiting", history: [{ event: "created", at: "2026-12-08T06:00:00.000Z" }] }), // unfixable — stays page-less
      // A draft with a page but no source: only the source is backfilled.
      { id: "draft-@financewala:salary", pickId: "@financewala:salary", page: "@financewala", title: "Why your salary feels smaller every year", status: "waiting" },
    ],
  });
  const result = repairPageHygiene(state, defaultBrains());
  assert.deepEqual(
    result.draftsRepaired.map((r) => `${r.id} → ${r.page}`),
    [
      "draft-@moneymind:emisip → @moneymind",
      "draft-@financewala:salary → @financewala",
      "draft-@wealthwisdom:x → @wealthwisdom",
    ],
  );
  assert.equal(state.drafts[0].page, "@moneymind");
  assert.equal(state.drafts[1].page, "@financewala");
  assert.equal(state.drafts[1].style.page, "@financewala", "style.page fixed to match");
  assert.equal(state.drafts[2].page, "@wealthwisdom");
  assert.equal(state.drafts[3].page, undefined, "unattributable draft is left alone, not given a blank page");
  // Source backfill: the page-less drafts got their pick's source too,
  // and the paged draft with no source got one.
  assert.equal(state.drafts[0].source, "fixture");
  assert.equal(state.drafts[1].source, "fixture");
  assert.equal(state.drafts[4].source, "fixture");
  assert.equal(state.drafts[2].source, undefined, "no pick, no source to backfill from");
  assert.deepEqual(
    result.sourcesRepaired.map((r) => `${r.id} → ${r.source}`),
    [
      "draft-@moneymind:emisip → fixture",
      "draft-@financewala:salary → fixture",
      "draft-@financewala:salary → fixture",
    ],
  );
});

test("repairPageHygiene: backfills views from the pick, so the voiceover's number line works", () => {
  const state = freshState({
    picks: [{ id: "@financewala:salary", page: "@financewala", score: 5.2, views: 52000, source: "fixture" }],
    drafts: [
      { id: "draft-@financewala:salary", pickId: "@financewala:salary", page: "@financewala", score: 5.2, status: "waiting" },
      { id: "draft-@financewala:other", pickId: "@financewala:salary", page: "@financewala", score: 5.2, views: 1000, status: "waiting" },
    ],
  });
  const result = repairPageHygiene(state, defaultBrains());
  assert.equal(state.drafts[0].views, 52000, "views backfilled from the pick");
  assert.equal(state.drafts[1].views, 1000, "a draft that already has views is left alone");
  assert.deepEqual(
    result.viewsRepaired.map((r) => `${r.id} → ${r.views}`),
    ["draft-@financewala:salary → 52000"],
  );
  // Idempotent: a second run finds nothing to backfill.
  const second = repairPageHygiene(state, defaultBrains());
  assert.deepEqual(second.viewsRepaired, []);
});

test("repairPageHygiene: drops the phantom brain — duplicates dropped, unique notes moved to their real page", () => {
  const duplicateNote = "Approved 2026-12-08: hook 'Five minutes of maths, years of difference.' worked (3.3x), Explainer format.";
  const uniqueNote = "Approved 2026-12-07: hook 'Three traps, one card.' worked (4.1x), List format.";
  const orphanNote = "Approved 2026-12-07: hook 'Nobody wrote this hook.' worked (9.9x), Story format.";
  const brains = defaultBrains();
  brains.pages["@moneymind"].learned = [duplicateNote, duplicateNote, "Older note.", "Older note."];
  brains.pages["@moneymind"].hooksThatWorked.push("Five minutes of maths, years of difference.", "Five minutes of maths, years of difference.");
  brains.pages["@moneymind"].rejectedTopics.push("EMI vs SIP", "EMI vs SIP");
  delete brains.pages["@moneymind"].handle;
  brains.pages[""] = {
    handle: "",
    tone: "",
    formats: [],
    hooksThatWorked: [],
    learned: [duplicateNote, uniqueNote, orphanNote],
    rejectedTopics: [],
  };
  // The unique note's draft: page-less, but its pick says @moneymind.
  // The duplicate note's draft is here too, so the duplicate branch
  // (already under the real page) is exercised, not just the
  // unattributable branch.
  const state = freshState({
    picks: [
      { id: "@moneymind:cardtraps", page: "@moneymind", score: 4.1 },
      { id: "@moneymind:emisip", page: "@moneymind", score: 3.3 },
    ],
    drafts: [
      pageLessDraft({ id: "draft-@moneymind:cardtraps", pickId: "@moneymind:cardtraps", hook: "Three traps, one card.", title: "Three traps, one card", status: "waiting", history: [{ event: "created", at: "2026-12-07T06:00:00.000Z" }] }),
      pageLessDraft({ id: "draft-@moneymind:emisip", pickId: "@moneymind:emisip", status: "waiting", history: [{ event: "created", at: "2026-12-08T06:00:00.000Z" }] }),
    ],
  });

  const result = repairPageHygiene(state, brains);
  assert.equal(result.phantomRemoved, true);
  assert.equal(result.notesMoved, 1, "the unique note moves to its real page");
  assert.equal(result.notesDropped, 2, "the duplicate and the unattributable note are dropped");
  assert.equal(result.brainsChanged, true);
  assert.equal(Object.hasOwn(brains.pages, ""), false, "phantom brain gone");

  const moneymind = brains.pages["@moneymind"];
  assert.equal(moneymind.handle, "@moneymind", "blank handle restored from the key");
  assert.ok(moneymind.learned.includes(uniqueNote), "unique note now lives under the real page");
  assert.equal(moneymind.learned.filter((n) => n === duplicateNote).length, 1, "duplicate note kept once");
  assert.equal(moneymind.learned.filter((n) => n === "Older note.").length, 1, "learned deduped");
  assert.equal(moneymind.hooksThatWorked.filter((h) => h === "Five minutes of maths, years of difference.").length, 1, "hooks deduped");
  assert.equal(moneymind.rejectedTopics.filter((t) => t === "EMI vs SIP").length, 1, "rejected topics deduped");
  assert.equal(moneymind.learned.includes(orphanNote), false, "unattributable note dropped, not moved");
});

test("repairPageHygiene is idempotent", () => {
  const brains = defaultBrains();
  brains.pages[""] = { handle: "", learned: ["Approved 2026-12-07: hook 'X.' worked (1.0x), Story format."], hooksThatWorked: [], rejectedTopics: [] };
  const state = freshState({
    picks: [{ id: "@moneymind:emisip", page: "@moneymind" }],
    drafts: [pageLessDraft({ status: "waiting", history: [{ event: "created", at: "2026-12-08T06:00:00.000Z" }] })],
  });
  const first = repairPageHygiene(state, brains);
  assert.equal(first.draftsRepaired.length, 1);
  assert.equal(first.phantomRemoved, true);
  const second = repairPageHygiene(state, brains);
  assert.deepEqual(second, { draftsRepaired: [], sourcesRepaired: [], viewsRepaired: [], nichesRepaired: [], phantomRemoved: false, notesMoved: 0, notesDropped: 0, brainsChanged: false });
});

test("regenerateDraft resolves a page-less draft's page from its pick instead of a blank style.page", () => {
  const brains = defaultBrains();
  const draft = pageLessDraft({ status: "waiting", history: [{ event: "created", at: "2026-12-08T06:00:00.000Z" }] });
  delete draft.script;
  const picksById = new Map([["@moneymind:emisip", { id: "@moneymind:emisip", page: "@moneymind" }]]);
  regenerateDraft(draft, brains, picksById);
  assert.equal(draft.page, "@moneymind");
  assert.equal(draft.style.page, "@moneymind");
});

// --- Fix 3: UI never shows undefined/unknown pages ---

test("dashboard perPage never contains undefined/unknown, even for a page-less draft", () => {
  const state = freshState({
    picks: [{ id: "@financewala:salary", page: "@financewala", status: "picked", score: 5.2 }],
    drafts: [
      { id: "draft-@financewala:salary", pickId: "@financewala:salary", page: "@financewala", status: "waiting" },
      { id: "draft-orphan", pickId: "gone", status: "waiting" }, // no page at all — the guard case
    ],
  });
  const dashboard = buildDashboard(state, config);
  const keys = Object.keys(dashboard.perPage);
  assert.deepEqual(keys, ["@financewala"]);
  assert.equal(keys.some((k) => k === "undefined" || k === "unknown"), false);
  assert.equal(dashboard.perPage["@financewala"].drafts, 1, "the page-less draft is not counted under any page");
  assert.match(dashboardSrc, /if \(!p\.page\) continue/, "picks loop skips page-less picks");
  assert.match(dashboardSrc, /if \(!d\.page\) continue/, "drafts loop skips page-less drafts");
  assert.equal(dashboardSrc.includes('?? "unknown"'), false, "no 'unknown' fallback left in dashboard.js");
});

test("UI filter options exclude falsy pages and the Brains view hides handle-less brains", () => {
  assert.match(appJs, /\.filter\(Boolean\)\.sort\(\)/, "picks + drafts filter lists drop falsy pages");
  assert.match(appJs, /\.filter\(\(p\) => p\.handle\)/, "brains view skips handle-less brains");
  // A repaired state produces no undefined/unknown filter entries:
  // the filter is built from [...new Set(pages)].filter(Boolean).
  const state = freshState({
    picks: [{ id: "@moneymind:emisip", page: "@moneymind" }],
    drafts: [pageLessDraft({ status: "waiting", history: [{ event: "created", at: "2026-12-08T06:00:00.000Z" }] })],
  });
  repairPageHygiene(state, defaultBrains());
  const draftPages = [...new Set(state.drafts.map((d) => d.page))].filter(Boolean).sort();
  assert.deepEqual(draftPages, ["@moneymind"]);
  assert.equal(draftPages.some((p) => p === "undefined" || p === "unknown"), false);
});

// --- Fix 4: show the source on every pick (and draft) ---

test("picks carry source and the UI card templates show it next to the page", async () => {
  const state = freshState();
  const { picks, newDrafts } = await runDailyPick(state, config, defaultBrains());
  assert.equal(picks.length, 29, "multi run scores all 29 example reels");
  assert.ok(picks.every((p) => p.source && ALL_SOURCES.includes(p.source)), "every pick has a known source");
  assert.deepEqual([...new Set(picks.map((p) => p.source))].sort(), ALL_SOURCES, "all four sources present");
  for (const d of newDrafts) {
    assert.equal(d.source, picks.find((p) => p.id === d.pickId).source, "draft source matches its pick");
  }

  // The card templates render the source (asserted on the template
  // string — there is no browser render harness in this repo).
  assert.match(appJs, /Source: \$\{esc\(sourceLabel\(p\.source\)\)\}/, "pick card shows Source: <label>");
  assert.match(appJs, /Source: \$\{esc\(sourceLabel\(d\.source\)\)\}/, "draft card shows Source: <label>");
  assert.match(appJs, /"youtube-example": "YouTube \(example\)"/, "YouTube source has a readable label");
  assert.match(appJs, /"reddit-example": "Reddit \(example\)"/, "Reddit source has a readable label");
});

// --- Fix 5: refresh legacy picks ---

test("runDailyPick on legacy 12-pick state yields 29 multi-source picks, drafting only not-yet-drafted picks", async () => {
  const legacy = await legacyPicks();
  assert.equal(legacy.length, 12, "the old fixture-only run had 12 picks");
  assert.ok(legacy.every((p) => !p.source), "legacy picks carry no source");

  // The top multi pick is already drafted in the legacy state — the
  // run must not draft it twice.
  const multiPages = await getCollector("multi").collect();
  const multiScored = pickReels(multiPages, { threshold: config.pickThreshold, limit: config.picksPerDay });
  const topPick = multiScored.find((r) => r.status === "picked");
  const alreadyDrafted = {
    id: `draft-${topPick.id}`,
    pickId: topPick.id,
    page: topPick.page,
    source: "fixture",
    title: topPick.title,
    status: "waiting",
  };

  const state = freshState({ picks: legacy, drafts: [alreadyDrafted], lastRunAt: "2026-12-07T06:00:00.000Z" });
  const { picks, newDrafts } = await runDailyPick(state, config, defaultBrains());
  assert.equal(picks.length, 29, "legacy 6 picks become the 29 multi-source picks");
  assert.ok(picks.every((p) => p.source && ALL_SOURCES.includes(p.source)), "every refreshed pick has a source");
  assert.deepEqual([...new Set(picks.map((p) => p.source))].sort(), ALL_SOURCES);
  assert.equal(newDrafts.length, 8, "9 picked (3 per niche) minus the 1 already drafted");
  assert.equal(newDrafts.some((d) => d.pickId === topPick.id), false, "no duplicate draft for the already-drafted pick");
  assert.equal(state.drafts.length, 9, "old draft kept, 8 new ones added");
});

test("picksNeedRefresh: legacy state needs it, current state and non-multi config do not", async () => {
  const legacy = await legacyPicks();
  assert.equal(picksNeedRefresh(freshState({ picks: legacy }), config), true, "sourceless picks predate multi-source");
  assert.equal(picksNeedRefresh(freshState({ picks: legacy.map((p) => ({ ...p, source: "fixture" })) }), config), true, "all-fixture picks predate it too");
  assert.equal(picksNeedRefresh(freshState({ picks: [] }), config), false, "empty state is first-boot's job, not the migration's");
  assert.equal(picksNeedRefresh(freshState({ picks: [{ id: "x", source: "youtube-example" }] }), config), false, "one multi-source pick proves the refresh happened");
  assert.equal(picksNeedRefresh(freshState({ picks: legacy }), { ...config, collector: "fixture" }), false, "single-collector config never refreshes");
});

test("maybeRefreshLegacyPicks runs the make flow once for legacy state and never for current state", async () => {
  const legacy = await legacyPicks();
  let calls = 0;
  const fakeMake = async (state) => {
    calls += 1;
    // Simulate what the real make does: picks gain multi sources.
    state.picks = [{ id: "a", source: "youtube-example" }, { id: "b", source: "fixture" }];
    return { newDrafts: [{ id: "d1" }] };
  };

  const legacyState = freshState({ picks: legacy });
  const first = await maybeRefreshLegacyPicks(legacyState, config, fakeMake);
  assert.deepEqual(first, { ran: true, newDrafts: 1 });
  assert.equal(calls, 1);
  // Second call: the state now has a multi-source pick — no re-run.
  assert.deepEqual(await maybeRefreshLegacyPicks(legacyState, config, fakeMake), { ran: false, newDrafts: 0 });
  assert.equal(calls, 1, "migration runs once, never again");

  const currentState = freshState({ picks: [{ id: "a", source: "news-example" }] });
  assert.deepEqual(await maybeRefreshLegacyPicks(currentState, config, fakeMake), { ran: false, newDrafts: 0 });
  assert.equal(calls, 1);

  const singleCollector = freshState({ picks: legacy });
  assert.deepEqual(await maybeRefreshLegacyPicks(singleCollector, { ...config, collector: "fixture" }, fakeMake), { ran: false, newDrafts: 0 });
  assert.equal(calls, 1);
});

// --- Wiring: runMake + server boot ---

test("runMake repairs page hygiene and reports it (brains file restored after)", async () => {
  const originalBrains = readFileSync(brainsFile, "utf8");
  try {
    const brains = defaultBrains();
    brains.pages[""] = { handle: "", learned: [], hooksThatWorked: [], rejectedTopics: [] };
    const state = freshState({
      picks: [{ id: "@moneymind:emisip", page: "@moneymind", score: 3.3 }],
      drafts: [pageLessDraft({ status: "waiting", history: [{ event: "created", at: "2026-12-08T06:00:00.000Z" }] })],
    });
    const result = await runMake(state, { ...config, collector: "fixture", picksPerDay: 0 }, brains);
    assert.equal(result.pageHygiene.draftsRepaired.length, 1);
    assert.equal(result.pageHygiene.phantomRemoved, true);
    assert.equal(Object.hasOwn(brains.pages, ""), false);
    assert.equal(state.drafts[0].page, "@moneymind");
    // The phantom removal was persisted (GET /api/brains serves the file).
    const saved = JSON.parse(readFileSync(brainsFile, "utf8"));
    assert.equal(Object.hasOwn(saved.pages, ""), false);
  } finally {
    writeFileSync(brainsFile, originalBrains);
  }
});

test("runMake on legacy state: the old page-less draft gains its page and source from the refreshed picks", async () => {
  const originalBrains = readFileSync(brainsFile, "utf8");
  try {
    const legacy = await legacyPicks();
    const brains = defaultBrains();
    const state = freshState({
      picks: legacy,
      drafts: [pageLessDraft({ status: "waiting", history: [{ event: "created", at: "2026-12-07T06:00:00.000Z" }] })],
      lastRunAt: "2026-12-07T06:00:00.000Z",
    });
    assert.equal(state.drafts[0].page, undefined);
    assert.equal(state.drafts[0].source, undefined);

    const result = await runMake(state, config, brains);
    assert.equal(result.picks.length, 29, "legacy picks refreshed to 29");
    assert.equal(state.drafts[0].page, "@moneymind", "page backfilled from the refreshed pick");
    assert.equal(state.drafts[0].source, "fixture", "source backfilled from the refreshed pick");
    assert.ok(result.pageHygiene.draftsRepaired.some((r) => r.id === "draft-@moneymind:emisip"));
    assert.ok(result.pageHygiene.sourcesRepaired.some((r) => r.id === "draft-@moneymind:emisip" && r.source === "fixture"));
  } finally {
    writeFileSync(brainsFile, originalBrains);
  }
});

test("server boot wires the hygiene repair and the legacy-pick refresh", () => {
  assert.match(serverSrc, /repairPageHygiene\(bootState, bootBrains\)/, "boot repairs page hygiene");
  assert.match(serverSrc, /maybeRefreshLegacyPicks\(bootState, config\)/, "boot refreshes legacy picks");
  assert.match(serverSrc, /Pick refresh — stored picks predate multi-source, re-ran collectors/, "boot logs the refresh");
  assert.match(serverSrc, /repairStaleDrafts\(bootState, bootBrains\)/, "stale-draft repair still runs at boot");
});
