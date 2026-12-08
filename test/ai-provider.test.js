import test from "node:test";
import assert from "node:assert/strict";
import {
  getProviderStatus,
  callMuse,
  withFallback,
  extractJson,
  DEFAULT_BASE_URL,
  DEFAULT_MODEL,
} from "../src/ai-provider.js";
import {
  platformCopy,
  platformCopyLive,
  dashboardInsights,
  dashboardInsightsLive,
  qualityReview,
  qualityReviewLive,
} from "../src/muse-ai.js";

// Save the env + fetch around each test that touches them, so no test
// leaks a key or a stub into the next one. No test here needs a real
// key or any real network: live calls are stubbed at global fetch.
function cleanEnv(t) {
  const saved = {
    MODEL_API_KEY: process.env.MODEL_API_KEY,
    MUSE_API_BASE_URL: process.env.MUSE_API_BASE_URL,
    MUSE_MODEL: process.env.MUSE_MODEL,
  };
  delete process.env.MODEL_API_KEY;
  delete process.env.MUSE_API_BASE_URL;
  delete process.env.MUSE_MODEL;
  const realFetch = globalThis.fetch;
  t.after(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    globalThis.fetch = realFetch;
  });
}

function goodDraft(overrides = {}) {
  const hook = "Your salary didn't shrink. Your money did.";
  return {
    id: "draft-@financewala:salary",
    title: "Why your salary feels smaller every year",
    page: "@financewala",
    hook,
    script: `${hook} This is about: Why your salary feels smaller every year.`,
    captions: { lines: [{ start: 0, end: 5, text: "Your salary didn't shrink." }] },
    durationS: 50,
    style: { tone: "Plain-spoken, rupee-first." },
    ...overrides,
  };
}

test("status reports in-app mode with no key set — never a fake connected", (t) => {
  cleanEnv(t);
  const s = getProviderStatus();
  assert.equal(s.provider, "meta-model-api");
  assert.equal(s.configured, false);
  assert.equal(s.mode, "in-app");
  assert.equal(s.baseUrl, DEFAULT_BASE_URL);
  assert.equal(s.model, DEFAULT_MODEL);
  assert.equal(s.lastChecked, null);
  assert.equal(s.lastError, null);
});

test("env overrides for base URL and model are honoured in status", (t) => {
  cleanEnv(t);
  process.env.MUSE_API_BASE_URL = "https://example.test/v1";
  process.env.MUSE_MODEL = "muse-spark-1.2";
  const s = getProviderStatus();
  assert.equal(s.baseUrl, "https://example.test/v1");
  assert.equal(s.model, "muse-spark-1.2");
  // Still unconfigured without a key — an override alone is not a connection.
  assert.equal(s.configured, false);
  assert.equal(s.mode, "in-app");
});

test("a key being set reports configured + live mode (no network involved)", (t) => {
  cleanEnv(t);
  process.env.MODEL_API_KEY = "test-key-not-real";
  const s = getProviderStatus();
  assert.equal(s.configured, true);
  assert.equal(s.mode, "live");
});

test("callMuse refuses without a key and makes NO network call", async (t) => {
  cleanEnv(t);
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    throw new Error("fetch must not be called without a key");
  };
  await assert.rejects(
    () => callMuse([{ role: "user", content: "hi" }]),
    (err) => err.code === "MUSE_NOT_CONFIGURED" && /MODEL_API_KEY is not set/.test(err.message),
  );
  assert.equal(fetchCalls, 0);
});

test("callMuse with a key calls POST {baseUrl}/v1/chat/completions with Bearer auth and returns the text", async (t) => {
  cleanEnv(t);
  process.env.MODEL_API_KEY = "test-key-not-real";
  const seen = [];
  globalThis.fetch = async (url, opts) => {
    seen.push({ url, opts });
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: "hello from Muse" } }] }),
    };
  };
  const text = await callMuse([{ role: "user", content: "hi" }]);
  assert.equal(text, "hello from Muse");
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, `${DEFAULT_BASE_URL}/v1/chat/completions`);
  assert.equal(seen[0].opts.method, "POST");
  assert.equal(seen[0].opts.headers.authorization, "Bearer test-key-not-real");
  const body = JSON.parse(seen[0].opts.body);
  assert.equal(body.model, DEFAULT_MODEL);
  assert.deepEqual(body.messages, [{ role: "user", content: "hi" }]);
  // A successful call clears lastError and stamps lastChecked.
  assert.equal(getProviderStatus().lastError, null);
  assert.ok(getProviderStatus().lastChecked);
});

test("callMuse honours env base URL and model overrides", async (t) => {
  cleanEnv(t);
  process.env.MODEL_API_KEY = "test-key-not-real";
  process.env.MUSE_API_BASE_URL = "https://example.test/v9";
  process.env.MUSE_MODEL = "muse-wonder-1.0";
  let seenUrl = "";
  let seenBody = "";
  globalThis.fetch = async (url, opts) => {
    seenUrl = url;
    seenBody = opts.body;
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: "ok" } }] }) };
  };
  await callMuse([{ role: "user", content: "hi" }]);
  assert.equal(seenUrl, "https://example.test/v9/v1/chat/completions");
  assert.equal(JSON.parse(seenBody).model, "muse-wonder-1.0");
});

test("callMuse throws a structured error on a non-2xx response", async (t) => {
  cleanEnv(t);
  process.env.MODEL_API_KEY = "test-key-not-real";
  globalThis.fetch = async () => ({
    ok: false,
    status: 401,
    text: async () => "invalid api key",
  });
  await assert.rejects(
    () => callMuse([{ role: "user", content: "hi" }]),
    (err) => err.code === "MUSE_HTTP_ERROR" && err.status === 401,
  );
  assert.match(getProviderStatus().lastError, /HTTP 401/);
});

test("callMuse throws a structured error on a network failure", async (t) => {
  cleanEnv(t);
  process.env.MODEL_API_KEY = "test-key-not-real";
  globalThis.fetch = async () => {
    throw new Error("socket hang up");
  };
  await assert.rejects(
    () => callMuse([{ role: "user", content: "hi" }]),
    (err) => err.code === "MUSE_NETWORK_ERROR",
  );
});

test("withFallback returns the live value on success and the fallback on failure", async () => {
  assert.equal(await withFallback(async () => "live", () => "in-app"), "live");
  assert.equal(await withFallback(async () => { throw new Error("boom"); }, () => "in-app"), "in-app");
  assert.equal(await withFallback(async () => { throw new Error("boom"); }, "plain-value"), "plain-value");
});

test("extractJson tolerates fenced JSON and plain JSON", () => {
  assert.deepEqual(extractJson('```json\n{"a": 1}\n```'), { a: 1 });
  assert.deepEqual(extractJson('{"a": 2}'), { a: 2 });
  assert.throws(() => extractJson("not json"), SyntaxError);
});

// --- Live-path fallback: with no key, every *Live function returns
// the deterministic in-app result, labelled muse-in-app.

test("platformCopyLive falls back to in-app copy with no key, labelled muse-in-app", async (t) => {
  cleanEnv(t);
  const live = await platformCopyLive(goodDraft(), "instagram");
  const sync = platformCopy(goodDraft(), "instagram");
  assert.equal(live.source, "muse-in-app");
  assert.deepEqual({ ...live, source: undefined }, { ...sync, source: undefined });
  const yt = await platformCopyLive(goodDraft(), "youtube");
  assert.equal(yt.source, "muse-in-app");
  assert.ok(yt.hashtags.includes("#Shorts"));
  await assert.rejects(() => platformCopyLive(goodDraft(), "tiktok"), /Unknown platform/);
});

test("dashboardInsightsLive falls back to the in-app note with no key, labelled muse-in-app", async (t) => {
  cleanEnv(t);
  const dash = {
    picksToday: 3,
    draftsByStatus: { waiting: 2, approved: 1, "posted-now": 0 },
    postedCrossPosts: 0,
    approvalStreak: 4,
    autopilotUnlockStreak: 10,
    autopilot: false,
    perReelViews: [{ title: "Top reel", score: 5.2 }],
  };
  const live = await dashboardInsightsLive(dash);
  assert.equal(live.source, "muse-in-app");
  assert.equal(live.insights, dashboardInsights(dash));
});

test("qualityReviewLive falls back to the in-app review with no key, labelled muse-in-app", async (t) => {
  cleanEnv(t);
  const live = await qualityReviewLive(goodDraft());
  const sync = qualityReview(goodDraft());
  assert.equal(live.source, "muse-in-app");
  assert.deepEqual({ ...live, source: undefined }, { ...sync, source: undefined });
  assert.equal(live.verdict, "pass");
});

// --- Live-path success: with a key and a stubbed fetch, the live
// result is labelled muse-live.

test("platformCopyLive uses the live reply when configured, labelled muse-live", async (t) => {
  cleanEnv(t);
  process.env.MODEL_API_KEY = "test-key-not-real";
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      choices: [{ message: { content: '{"title": "Live title", "caption": "Live caption", "hashtags": ["#live"]}' } }],
    }),
  });
  const live = await platformCopyLive(goodDraft(), "instagram");
  assert.equal(live.source, "muse-live");
  assert.equal(live.title, "Live title");
  assert.equal(live.caption, "Live caption");
  assert.deepEqual(live.hashtags, ["#live"]);
});

test("a bad live reply falls back to in-app instead of failing", async (t) => {
  cleanEnv(t);
  process.env.MODEL_API_KEY = "test-key-not-real";
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ choices: [{ message: { content: "not json at all" } }] }),
  });
  const live = await platformCopyLive(goodDraft(), "instagram");
  assert.equal(live.source, "muse-in-app");
  assert.equal(live.caption, platformCopy(goodDraft(), "instagram").caption);
});

test("qualityReviewLive never lets a live pass override a deterministic fail", async (t) => {
  cleanEnv(t);
  process.env.MODEL_API_KEY = "test-key-not-real";
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      choices: [{ message: { content: '{"verdict": "pass", "reasons": [], "warnings": []}' } }],
    }),
  });
  const bad = goodDraft({ hook: "", script: "No hook here." });
  const live = await qualityReviewLive(bad);
  assert.equal(live.source, "muse-live");
  assert.equal(live.verdict, "fail");
  assert.equal(live.blocked, true);
});
