// UI render harness — loads the real public/app.js in Node with a
// stubbed DOM + fetch, so the draft-card rendering can be tested
// without a browser.
//
// Why this exists (live Chrome E2E, 2026-12-08): after the tester
// approved/posted/rejected all three drafts, every action button was
// gone from every draft card. That was by design for decided drafts
// (only waiting drafts get buttons) — but it also meant an approved
// draft could not be rendered, and there was no test pinning down
// which buttons a card must show. These tests pin the contract:
// waiting drafts always show all five actions (including after a
// simulated full page reload), approved/posted drafts keep Render,
// rejected drafts show their terminal text and no decision buttons.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const appJs = readFileSync(join(root, "public", "app.js"), "utf8");

function stubElement(id) {
  return {
    id,
    innerHTML: "",
    textContent: "",
    value: "",
    disabled: false,
    hidden: false,
    dataset: {},
    classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
    addEventListener() {},
    setAttribute() {},
    removeAttribute() {},
    querySelector: () => null,
    querySelectorAll: () => [],
    style: {},
  };
}

function waitingDraft() {
  return {
    id: "draft-@financewala:salary",
    pickId: "@financewala:salary",
    page: "@financewala",
    niche: "finance",
    source: "fixture",
    title: "Why your salary feels smaller every year",
    shape: "Explainer",
    durationS: 34,
    hook: "Your salary didn't shrink. Your money did.",
    score: 5.2,
    script: "Your salary didn't shrink. Your money did. This is about: Why your salary feels smaller every year.",
    beats: ["Hook (first 6 seconds): Your salary didn't shrink. Your money did."],
    style: { tone: "Plain-spoken, rupee-first.", page: "@financewala" },
    captions: {
      lines: [{ start: 0, end: 3.78, text: "Your salary didn't shrink. Your" }],
      note: "Caption plan only — no video is rendered and no captions are burned in.",
    },
    status: "waiting",
    createdAt: "2026-12-08T06:00:00.000Z",
    history: [{ event: "created", at: "2026-12-08T06:00:00.000Z", detail: "Draft created." }],
    quality: {
      verdict: "needs-work",
      blocked: false,
      verdictLine: "Needs work — postable, but: Duration 34s is outside the 45–60s window.",
      originality: { pass: true, sourceId: "@financewala:salary", inspirationOnly: true },
    },
  };
}

function draftWithStatus(draft, status, extra = {}) {
  return { ...draft, status, ...extra };
}

// Run app.js once in a fresh stub DOM, as a full page load would.
// `fixtures` maps API paths to JSON bodies; `hash` is the starting
// location hash. Returns the stub elements after the async loaders
// have had a chance to run.
async function loadApp(fixtures, hash = "#drafts") {
  const elements = new Map();
  const documentStub = {
    getElementById: (id) => {
      if (!elements.has(id)) elements.set(id, stubElement(id));
      return elements.get(id);
    },
    querySelectorAll: () => [],
  };
  const calls = {};
  const fetchStub = async (url) => {
    const path = String(url).split("?")[0];
    calls[path] = (calls[path] ?? 0) + 1;
    const body = fixtures[path];
    if (body === undefined) return { json: async () => ({ error: `no fixture for ${path}` }) };
    return { json: async () => (typeof body === "function" ? body(url) : body) };
  };
  const ctx = {
    document: documentStub,
    fetch: fetchStub,
    location: { hash },
    history: { replaceState() {} },
    window: { addEventListener() {} },
    alert: () => {},
    confirm: () => true,
    console,
    setTimeout,
    clearTimeout,
    URL,
    Date,
    JSON,
    Math,
    Promise,
    encodeURIComponent,
    decodeURIComponent,
  };
  ctx.window.document = documentStub;
  vm.createContext(ctx);
  vm.runInContext(appJs, ctx, { filename: "app.js" });
  // The loaders are async — give them time to fetch and render.
  await new Promise((r) => setTimeout(r, 100));
  // Return the vm context too, so a test can seed module state (e.g.
  // stored per-draft feedback) and re-run a loader in the same page,
  // and the per-path fetch counts, so a test can prove a poll fired.
  return { elements, get: (id) => elements.get(id)?.innerHTML ?? "", ctx, calls };
}

function baseFixtures(drafts, aiMode = "in-app") {
  return {
    "/api/status": {
      approvalsInRow: 0,
      autopilotUnlockStreak: 10,
      autopilotUnlocked: false,
      autopilot: false,
      postingTimes: ["13:00", "19:30"],
      nextPostingTime: "19:30",
      lastRunAt: "2026-12-08T06:00:00.000Z",
    },
    "/api/dashboard": {
      picksToday: 3,
      picksSkipped: 16,
      draftsTotal: drafts.length,
      draftsByStatus: { waiting: 0, approved: 0, "posted-now": 0, rejected: 0 },
      postedDrafts: 0,
      postedCrossPosts: 0,
      inProduction: 0,
      approvalStreak: 0,
      autopilotUnlockStreak: 10,
      autopilot: false,
      perPage: {},
      perNiche: [],
      perReelViews: [],
      insights: "3 picks today.",
    },
    "/api/niches": {
      niches: [
        { id: "finance", label: "Finance", blurb: "Money.", pages: ["@financewala"], channels: { instagram: "@itz.finance", youtube: "iTz Finance Shorts" }, picks: 4, picked: 3, drafts: 1, waiting: 1, approved: 0, posted: 0, rejected: 0 },
        { id: "tech", label: "Tech", blurb: "Gadgets.", pages: ["@techbytes"], channels: { instagram: "@itz.tech", youtube: "iTz Tech Shorts" }, picks: 3, picked: 2, drafts: 0, waiting: 0, approved: 0, posted: 0, rejected: 0 },
        { id: "fitness", label: "Fitness", blurb: "Workouts.", pages: ["@fitfuel"], channels: { instagram: "@itz.fitness", youtube: "iTz Fitness Shorts" }, picks: 3, picked: 2, drafts: 0, waiting: 0, approved: 0, posted: 0, rejected: 0 },
        { id: "general", label: "General", blurb: "Fallback.", pages: [], channels: { instagram: "@itz", youtube: "iTz Shorts" }, picks: 0, picked: 0, drafts: 0, waiting: 0, approved: 0, posted: 0, rejected: 0 },
      ],
    },
    "/api/picks": { picks: [], example: true },
    "/api/drafts": { drafts },
    "/api/brains": { designer: { brandGuidelines: [] }, pages: {} },
    "/api/connections": { connections: [] },
    "/api/posted": { posted: [] },
    "/api/permissions": { allowed: [], never: [], connections: [] },
    "/api/ai/status": {
      provider: "meta-model-api",
      configured: aiMode === "live",
      mode: aiMode,
      baseUrl: "https://api.meta.ai/v1",
      model: "muse-spark-1.3",
      lastChecked: null,
      lastError: null,
    },
  };
}

test("waiting draft card shows all six action buttons", async () => {
  const { get } = await loadApp(baseFixtures([waitingDraft()]));
  const html = get("drafts");
  assert.match(html, /data-post-now="draft-@financewala:salary"/);
  assert.match(html, /data-approve="draft-@financewala:salary"/);
  assert.match(html, /data-reject="draft-@financewala:salary"/);
  assert.match(html, /data-regenerate="draft-@financewala:salary"/);
  assert.match(html, /data-render="draft-@financewala:salary"/);
  // Preview is the sixth: the video must be checkable BEFORE
  // approving it for a scheduled post.
  assert.match(html, /data-preview="draft-@financewala:salary"/);
  assert.match(html, /Why your salary feels smaller every year/);
  assert.match(html, /Script/);
  assert.match(html, /Caption plan/);
  // The card says which niche the draft is for and where it goes.
  assert.match(html, /Niche: Finance/);
  assert.match(html, /Goes to: Finance → @itz\.finance \(Instagram\) \+ iTz Finance Shorts \(YouTube\)/);
});

test("niches view shows each niche with its pages and destination channels", async () => {
  const { get } = await loadApp(baseFixtures([waitingDraft()]), "#niches");
  const html = get("niches");
  assert.match(html, /Finance/);
  assert.match(html, /@financewala/);
  assert.match(html, /@itz\.finance/);
  assert.match(html, /iTz Finance Shorts/);
  assert.match(html, /Tech/);
  assert.match(html, /@techbytes/);
  assert.match(html, /@itz\.tech/);
  assert.match(html, /Fitness/);
  assert.match(html, /@fitfuel/);
  assert.match(html, /iTz Fitness Shorts/);
});

test("buttons still render after a simulated full page reload", async () => {
  // A reload is a fresh JS context + fresh stubs with the same server
  // data: run the harness twice and assert both renders have buttons.
  const fixtures = baseFixtures([waitingDraft()]);
  const first = await loadApp(fixtures);
  const second = await loadApp(fixtures);
  for (const run of [first, second]) {
    const html = run.get("drafts");
    assert.match(html, /data-approve="draft-@financewala:salary"/);
    assert.match(html, /data-post-now="draft-@financewala:salary"/);
    assert.match(html, /data-reject="draft-@financewala:salary"/);
    assert.match(html, /data-render="draft-@financewala:salary"/);
  }
});

test("approved and posted drafts keep the Render button, but no decision buttons", async () => {
  const base = waitingDraft();
  const approved = draftWithStatus(base, "approved", { scheduledFor: "19:30", approvedBy: "you" });
  const posted = draftWithStatus(
    { ...base, id: "draft-@financewala:503020" },
    "posted-now",
  );
  const { get } = await loadApp(baseFixtures([approved, posted]));
  const html = get("drafts");
  assert.match(html, /Approved ✓ for 19:30/);
  assert.match(html, /Posted now \(simulated — no real posting yet\)/);
  // Render is a production step, not a decision: available on decided drafts.
  assert.match(html, /data-render="draft-@financewala:salary"/);
  assert.match(html, /data-render="draft-@financewala:503020"/);
  // Preview too — an approved draft's video must still be checkable
  // before its scheduled post goes out.
  assert.match(html, /data-preview="draft-@financewala:salary"/);
  assert.match(html, /data-preview="draft-@financewala:503020"/);
  // No decision buttons on decided drafts.
  assert.doesNotMatch(html, /data-approve="/);
  assert.doesNotMatch(html, /data-post-now="/);
  assert.doesNotMatch(html, /data-reject="/);
});

test("an open preview shows the real video player and the caption style editor", async () => {
  // The preview is the actual rendered MP4, not a mock — plus the
  // .srt download, Muse's style suggestion and the style editor.
  const done = draftWithStatus(waitingDraft(), "approved", {
    scheduledFor: "19:30",
    approvedBy: "you",
    renderStatus: "done",
    renderMp4: "data/renders/draft-@financewala:salary.mp4",
    renderSrt: "data/renders/draft-@financewala:salary.srt",
    renderVoiceover: "data/renders/draft-@financewala:salary.voiceover.mp3",
    renderNarration: [
      { text: "Your salary didn't shrink. Your money did.", start: 0, end: 3.6 },
      { text: "This is about: Why your salary feels smaller every year.", start: 3.9, end: 8.1 },
    ],
    captionStyle: {
      styleId: "karaoke", font: "Arial", size: 72, textColor: "#FFFFFF", activeColor: "#FFE500",
      outlineColor: "#000000", border: 4, shadow: 2, background: "none", animation: "highlight",
      position: "bottom", case: "upper", maxWords: 4, pop: 0,
    },
    captionSuggestion: { styleId: "clean", reason: "Finance reads best plain and trustworthy." },
  });
  const { get, ctx } = await loadApp(baseFixtures([done]));
  assert.doesNotMatch(get("drafts"), /<video/, "preview closed by default");
  // Open the preview the way the Preview button would: module state.
  vm.runInContext("previewOpen.add('draft-@financewala:salary'); loadDrafts()", ctx);
  await new Promise((r) => setTimeout(r, 100));
  const html = get("drafts");
  assert.match(html, /<video controls[^>]*src="\/renders\/draft-%40financewala%3Asalary\.mp4"/);
  assert.match(html, /Download captions \(\.srt\)/);
  assert.match(html, /Download voiceover \(\.mp3\)/);
  assert.match(html, /Voiceover \(AI, en-IN\) says:/);
  assert.match(html, /Your salary didn.t shrink/);
  assert.match(html, /Caption style: Karaoke/);
  assert.match(html, /Muse suggests:.*Clean/);
  assert.match(html, /Finance reads best plain and trustworthy/);
  assert.match(html, /data-style-field="preset"/);
  assert.match(html, /data-style-field="position"/);
  assert.match(html, /data-style-field="animation"/);
  assert.match(html, /data-style-field="size"/);
  assert.match(html, /data-style-field="textColor"/);
  assert.match(html, /data-style-field="font"/);
  assert.match(html, /data-apply-style="draft-@financewala:salary"/);
});

test("an open preview on an unrendered draft says the render is coming", async () => {
  const { get, ctx } = await loadApp(baseFixtures([waitingDraft()]));
  vm.runInContext("previewOpen.add('draft-@financewala:salary'); loadDrafts()", ctx);
  await new Promise((r) => setTimeout(r, 100));
  assert.match(get("drafts"), /Preview appears here once the render finishes/);
  assert.doesNotMatch(get("drafts"), /<video/);
});

test("rejected draft shows terminal text and no action buttons", async () => {
  const rejected = draftWithStatus(waitingDraft(), "rejected");
  const { get } = await loadApp(baseFixtures([rejected]));
  const html = get("drafts");
  assert.match(html, /Rejected/);
  assert.doesNotMatch(html, /data-approve="/);
  assert.doesNotMatch(html, /data-post-now="/);
  assert.doesNotMatch(html, /data-reject="/);
  assert.doesNotMatch(html, /data-render="/);
});

test("dashboard AI status line matches the provider mode (in-app)", async () => {
  const { get } = await loadApp(baseFixtures([waitingDraft()], "in-app"), "#dashboard");
  const html = get("dashboard");
  assert.match(html, /Muse AI: in-app — no API key set; live only with MODEL_API_KEY/);
  assert.doesNotMatch(html, /Muse AI: live/);
});

test("dashboard AI status line matches the provider mode (live)", async () => {
  const { get } = await loadApp(baseFixtures([waitingDraft()], "live"), "#dashboard");
  const html = get("dashboard");
  assert.match(html, /Muse AI: live \(Meta Model API, model muse-spark-1\.3\)/);
});

test("a failed render replaces the stale 'started' banner with the failure", async () => {
  // Live Chrome re-test, 2026-12-08: the click set "Render started in
  // the background", the background render then failed at once
  // (FFmpeg missing), and the stale banner stayed next to the
  // "Render: failed" line. loadDrafts must reconcile the two.
  const failed = {
    ...waitingDraft(),
    status: "approved",
    renderStatus: "failed",
    renderError: "FFmpeg is not installed on this machine (ffmpeg not found) — rendering needs FFmpeg.",
  };
  const { get, ctx } = await loadApp(baseFixtures([failed]));
  vm.runInContext(
    `draftFeedback["draft-@financewala:salary"] = { kind: "ok", text: "Render started in the background (takes ~2x realtime) — refresh in a bit; the draft will show Rendered when done. Demo background — replace with real footage before publishing." };`,
    ctx,
  );
  await vm.runInContext("loadDrafts()", ctx);
  const html = get("drafts");
  assert.doesNotMatch(html, /Render started in the background/);
  assert.match(html, /Render failed: FFmpeg is not installed on this machine/);
  assert.match(html, /Render: failed — FFmpeg is not installed on this machine/);
});

test("a finished render replaces the stale 'started' banner with the done message", async () => {
  const done = {
    ...waitingDraft(),
    status: "approved",
    renderStatus: "done",
    renderMp4: "data/renders/draft-@financewala:salary.mp4",
  };
  const { get, ctx } = await loadApp(baseFixtures([done]));
  vm.runInContext(
    `draftFeedback["draft-@financewala:salary"] = { kind: "ok", text: "Render started in the background (takes ~2x realtime) — refresh in a bit; the draft will show Rendered when done. Demo background — replace with real footage before publishing." };`,
    ctx,
  );
  await vm.runInContext("loadDrafts()", ctx);
  const html = get("drafts");
  assert.doesNotMatch(html, /Render started in the background/);
  assert.match(html, /Rendered \(AI voiceover \+ generated background/);
  // The done line now links the video file instead of printing the
  // path as plain text (render check in the user's Chrome, 2026-12-08).
  assert.match(html, /Render: done — <a href="\/renders\/draft-%40financewala%3Asalary\.mp4" target="_blank" rel="noopener">Open video<\/a> \(data\/renders\/draft-@financewala:salary\.mp4\)/);
});

test("a still-running render keeps the 'started' banner", async () => {
  const rendering = { ...waitingDraft(), status: "approved", renderStatus: "rendering" };
  const { get, ctx } = await loadApp(baseFixtures([rendering]));
  vm.runInContext(
    `draftFeedback["draft-@financewala:salary"] = { kind: "ok", text: "Render started in the background (takes ~2x realtime) — refresh in a bit; the draft will show Rendered when done. Demo background — replace with real footage before publishing." };`,
    ctx,
  );
  await vm.runInContext("loadDrafts()", ctx);
  const html = get("drafts");
  assert.match(html, /Render started in the background/);
  assert.match(html, /Render: rendering/);
  vm.runInContext("clearTimeout(draftsPollTimer)", ctx);
});

test("a finished render links the video file from its draft card", async () => {
  // Render check in the user's Chrome, 2026-12-08: the render
  // finished, but the file path was plain text — the video could not
  // be opened from the app. The card now links it via /renders/.
  const done = {
    ...waitingDraft(),
    status: "approved",
    renderStatus: "done",
    renderMp4: "D:\\autoStudio\\auto-studio\\data\\renders\\draft-@financewala:salary.mp4",
  };
  const { get } = await loadApp(baseFixtures([done]));
  const html = get("drafts");
  assert.match(html, /<a href="\/renders\/draft-%40financewala%3Asalary\.mp4" target="_blank"/);
  assert.match(html, /Open video/);
});

test("while a render runs, drafts re-load on their own every 10 seconds", async () => {
  // Same Chrome check: the card kept showing "rendering" until a
  // manual refresh. While any render is running, loadDrafts now
  // re-schedules itself, so the done state appears without refresh.
  const rendering = { ...waitingDraft(), status: "approved", renderStatus: "rendering" };
  const { calls, ctx } = await loadApp(baseFixtures([rendering]));
  const before = calls["/api/drafts"] ?? 0;
  assert.ok(before >= 1, "drafts were loaded once at boot");
  await new Promise((r) => setTimeout(r, 11000));
  assert.ok((calls["/api/drafts"] ?? 0) > before, "drafts re-loaded while rendering");
  vm.runInContext("clearTimeout(draftsPollTimer)", ctx);
});
