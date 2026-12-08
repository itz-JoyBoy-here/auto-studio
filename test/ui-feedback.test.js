// UI feedback test — runs the REAL public/app.js in node:vm against
// a small fake DOM + stubbed fetch, and clicks the actual Drafts
// buttons. This is the path the live test showed failing silently:
// approve on a blocked draft must surface the exact reasons in the
// draft card (never an alert, never nothing), success must confirm,
// and a network failure must say so. No browser needed.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { defaultBrains } from "../src/brain.js";
import { buildCaptionPlan } from "../src/captions.js";
import { qualityReview } from "../src/muse-ai.js";
import { regenerateDraft } from "../src/draft-repair.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const appSrc = readFileSync(join(root, "public", "app.js"), "utf8");

const flush = async (n = 8) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};

// --- Fake DOM: just enough for app.js ---

function parseButtons(html) {
  const buttons = [];
  for (const m of html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)) {
    const dataset = {};
    for (const a of m[1].matchAll(/data-([a-z-]+)="([^"]*)"/g)) {
      dataset[a[1].replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = a[2];
    }
    const btn = {
      dataset,
      disabled: false,
      textContent: m[2].trim(),
      _listeners: {},
      addEventListener(type, fn) {
        (this._listeners[type] ??= []).push(fn);
      },
      async click() {
        for (const fn of this._listeners.click ?? []) await fn.call(this);
      },
    };
    buttons.push(btn);
  }
  return buttons;
}

function makeDocument() {
  const byId = new Map();
  let draftButtons = [];
  const document = {
    getElementById(id) {
      if (!byId.has(id)) {
        const el = {
          id,
          textContent: "",
          value: "",
          hidden: false,
          disabled: false,
          dataset: {},
          classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
          _listeners: {},
          addEventListener(type, fn) {
            (this._listeners[type] ??= []).push(fn);
          },
          setAttribute() {},
          removeAttribute() {},
        };
        let html = "";
        Object.defineProperty(el, "innerHTML", {
          get: () => html,
          set: (v) => {
            html = String(v);
            if (id === "drafts") draftButtons = parseButtons(html);
          },
        });
        byId.set(id, el);
      }
      return byId.get(id);
    },
    querySelectorAll(sel) {
      const m = sel.match(/^\[data-([a-z-]+)\]$/);
      if (!m) return [];
      const key = m[1].replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      return draftButtons.filter((b) => key in b.dataset);
    },
  };
  return { document, draftsEl: () => byId.get("drafts"), buttons: () => draftButtons };
}

// --- Canned server state (the stub's "database") ---

function makeDrafts() {
  const stale = {
    id: "draft-stale",
    pickId: "stale",
    page: "@financewala",
    title: "Why your salary feels smaller every year",
    shape: "Explainer",
    durationS: 34,
    hook: "Your salary didn't shrink. Your money did.",
    score: 5.2,
    status: "waiting",
    createdAt: "2026-12-08T00:00:00.000Z",
    history: [{ event: "created", at: "2026-12-08T00:00:00.000Z", detail: "Draft created." }],
  };
  const good = {
    ...stale,
    id: "draft-good",
    pickId: "good",
    title: "The 50/30/20 rule in 30 seconds",
    hook: "50% needs. 30% wants. 20% future you.",
    script: "50% needs. 30% wants. 20% future you. This is about: The 50/30/20 rule in 30 seconds. The problem in one line — what it costs you. The number that proves it. What to do instead, in one step. Takeaway: one thing to do today.",
    beats: ["Hook (first 6 seconds): 50% needs. 30% wants. 20% future you.", "The problem in one line — what it costs you."],
    style: { page: "@financewala", tone: "Plain-spoken." },
    captions: buildCaptionPlan(
      { hook: "50% needs. 30% wants. 20% future you.", text: "50% needs. 30% wants. 20% future you. This is about the rule." },
      34,
    ),
  };
  return { stale, good };
}

async function setup() {
  const { document, draftsEl, buttons } = makeDocument();
  const { stale, good } = makeDrafts();
  const drafts = [stale, good];
  const alerts = [];
  let throwNextFetch = false;

  const routes = new Map([
    ["GET /api/status", () => ({ status: 200, body: { approvalsInRow: 0, autopilotUnlockStreak: 10, autopilotUnlocked: false, autopilot: false, postingTimes: ["13:00", "19:30"], nextPostingTime: "19:30", lastRunAt: null } })],
    ["GET /api/dashboard", () => ({ status: 200, body: { picksToday: 0, picksSkipped: 0, draftsByStatus: { waiting: 2 }, postedDrafts: 0, postedCrossPosts: 0, inProduction: 0, approvalStreak: 0, autopilotUnlockStreak: 10, autopilot: false, insights: "test", perReelViews: [] } })],
    ["GET /api/picks", () => ({ status: 200, body: { picks: [] } })],
    ["GET /api/drafts", () => ({ status: 200, body: { drafts: drafts.map((d) => ({ ...d, quality: qualityReview(d) })) } })],
    ["GET /api/brains", () => ({ status: 200, body: { designer: { brandGuidelines: [] }, pages: {} } })],
    ["GET /api/connections", () => ({ status: 200, body: { connections: [] } })],
    ["GET /api/posted", () => ({ status: 200, body: { posted: [] } })],
    ["GET /api/ai/status", () => ({ status: 200, body: { provider: "meta-model-api", configured: false, mode: "in-app", baseUrl: "https://api.meta.ai/v1", model: "muse-spark-1.3", lastChecked: null, lastError: null } })],
    ["GET /api/niches", () => ({ status: 200, body: { niches: [{ id: "finance", label: "Finance", blurb: "Money.", pages: ["@financewala"], channels: { instagram: "@itz.finance", youtube: "iTz Finance Shorts" }, picks: 0, picked: 0, drafts: 0, waiting: 0, approved: 0, posted: 0, rejected: 0 }] } })],
    ["POST /api/drafts/draft-stale/approve", () => {
      const quality = qualityReview(stale);
      return { status: 400, body: { error: "Draft fails the Muse quality review — posting is blocked.", quality } };
    }],
    ["POST /api/drafts/draft-good/approve", () => {
      good.status = "approved";
      good.scheduledFor = "19:30";
      return { status: 200, body: { draft: good, approvalsInRow: 1, crossPosts: [] } };
    }],
    ["POST /api/drafts/draft-stale/regenerate", () => {
      const result = regenerateDraft(stale, defaultBrains());
      return { status: 200, body: { draft: stale, ...result } };
    }],
  ]);

  async function fetchStub(path, opts = {}) {
    if (throwNextFetch) {
      throwNextFetch = false;
      throw new Error("network down");
    }
    const handler = routes.get(`${opts.method || "GET"} ${path}`);
    if (!handler) throw new Error(`unexpected fetch: ${opts.method || "GET"} ${path}`);
    const res = handler(path, opts);
    return { ok: res.status < 400, status: res.status, json: async () => res.body };
  }

  const ctx = vm.createContext({
    document,
    fetch: fetchStub,
    location: { hash: "" },
    history: { replaceState() {} },
    window: { addEventListener() {} },
    alert: (...args) => alerts.push(args.join(" ")),
    console,
    // Browser globals app.js uses: the drafts poll re-loads while a
    // render runs, so both timer functions must exist in the context.
    setTimeout,
    clearTimeout,
  });
  vm.runInContext(appSrc, ctx);
  vm.runInContext("showView('drafts')", ctx);
  await flush();
  return {
    ctx, draftsEl, buttons, alerts,
    html: () => draftsEl()?.innerHTML ?? "",
    button: (attr, id) => buttons().find((b) => b.dataset[attr] === id),
    failNextFetch: () => { throwNextFetch = true; },
  };
}

// --- Tests ---

test("Drafts view shows a good draft's script, beats and caption plan — visibly, not in a collapsed toggle", async () => {
  const t = await setup();
  const html = t.html();
  assert.match(html, /The 50\/30\/20 rule in 30 seconds/);
  assert.match(html, /50% needs\. 30% wants\. 20% future you\./); // script text
  assert.match(html, /Hook \(first 6 seconds\): 50% needs/); // beats
  assert.match(html, /Caption plan — 9:16, word-timed/);
  assert.match(html, /0\.00–/); // caption line times
  assert.match(html, /future you\. This is about/); // caption line text
  assert.match(html, /the rule\./); // last caption line
  assert.doesNotMatch(html, /<details><summary>Script<\/summary>/);
  assert.doesNotMatch(html, /<details><summary>Caption plan/);
});

test("a stale draft says plainly it has no script / no captions, with a Regenerate button", async () => {
  const t = await setup();
  const html = t.html();
  assert.match(html, /No script yet — regenerate/);
  assert.match(html, /No caption plan yet — regenerate/);
  assert.ok(t.button("regenerate", "draft-stale"), "stale draft has a Regenerate button");
});

test("approve on a failing draft surfaces the exact quality reasons inline in the draft card", async () => {
  const t = await setup();
  await t.button("approve", "draft-stale").click();
  await flush();
  const html = t.html();
  assert.match(html, /Approve blocked by the Muse quality review/);
  assert.match(html, /Hook is not in the script\./);
  assert.match(html, /Missing script\./);
  assert.match(html, /Missing captions\./);
  assert.deepEqual(t.alerts, [], "no alert() — the reasons are inline, not a popup");
  // Still waiting: the approve button is still there.
  assert.ok(t.button("approve", "draft-stale"), "draft still waiting after a blocked approve");
});

test("approve on a good draft confirms inline, and the card shows Approved", async () => {
  const t = await setup();
  await t.button("approve", "draft-good").click();
  await flush();
  const html = t.html();
  assert.match(html, /Approved for 19:30\./);
  assert.match(html, /Approved ✓ for 19:30/);
  assert.deepEqual(t.alerts, [], "no alert() on success either");
});

test("regenerate rebuilds a stale draft and the card then shows its script and captions", async () => {
  const t = await setup();
  await t.button("regenerate", "draft-stale").click();
  await flush();
  const html = t.html();
  assert.match(html, /Regenerated script \+ caption plan \(\d+ caption lines\)\./);
  assert.match(html, /Your salary didn't shrink\. Your money did\./); // script now visible
  assert.match(html, /Hook \(first 6 seconds\): Your salary didn't shrink/); // beats now visible
  assert.doesNotMatch(html, /No script yet — regenerate/);
  assert.doesNotMatch(html, /No caption plan yet — regenerate/);
});

test("a network failure on approve says so inline instead of failing silently", async () => {
  const t = await setup();
  t.failNextFetch();
  await t.button("approve", "draft-good").click();
  await flush();
  assert.match(t.html(), /Couldn't reach the server \(network down\) — nothing changed\. Try again\./);
  assert.deepEqual(t.alerts, [], "no alert() on a network failure either");
});
