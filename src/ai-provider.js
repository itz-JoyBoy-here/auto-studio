// AI provider — the live Muse connection (Meta Model API), with honest
// status and graceful fallback.
//
// The Meta Model API is Meta's public API for its models (docs:
// https://dev.meta.ai/docs/overview and https://dev.meta.ai/docs/quickstart).
// It is branded "Meta Model API", not "Muse API". The chat endpoint is
// OpenAI-compatible: POST {baseUrl}/v1/chat/completions with a Bearer
// API key. Endpoint details here come from the public docs and are
// treated as "per public docs, to be re-confirmed": the base URL and
// model are configurable via env so a docs change is a config change,
// not a code change.
//
// NO API key exists for this project and none is hardcoded or invented
// here. Without MODEL_API_KEY set, the provider reports mode "in-app"
// and every live call refuses WITHOUT attempting a network call — the
// deterministic in-app Muse logic in src/muse-ai.js is used instead.
// Nothing in this module ever claims a live connection that does not
// exist; getProviderStatus() is the honest source of truth.
//
// Zero new dependencies: the built-in fetch in Node >= 18.

export const DEFAULT_BASE_URL = "https://api.meta.ai/v1";
export const DEFAULT_MODEL = "muse-spark-1.3";

// Last live attempt, for the status endpoint. null until a live call
// is attempted; lastError is cleared on a successful call.
let lastChecked = null;
let lastError = null;

export function getProviderConfig() {
  return {
    baseUrl: (process.env.MUSE_API_BASE_URL ?? "").trim() || DEFAULT_BASE_URL,
    model: (process.env.MUSE_MODEL ?? "").trim() || DEFAULT_MODEL,
    apiKey: (process.env.MODEL_API_KEY ?? "").trim(),
  };
}

// Honest status: configured is true only when a non-empty
// MODEL_API_KEY is present. mode is "live" only then — with no key
// it is "in-app" and no live connection is claimed.
export function getProviderStatus() {
  const { baseUrl, model, apiKey } = getProviderConfig();
  const configured = apiKey.length > 0;
  return {
    provider: "meta-model-api",
    configured,
    mode: configured ? "live" : "in-app",
    baseUrl,
    model,
    lastChecked,
    lastError,
  };
}

export class MuseApiError extends Error {
  constructor(message, { status = null, code = "MUSE_API_ERROR" } = {}) {
    super(message);
    this.name = "MuseApiError";
    this.status = status;
    this.code = code;
  }
}

// One chat-completions call. messages is an OpenAI-style array of
// { role, content }. Returns the reply text on success; throws a
// MuseApiError on a missing key, a non-2xx response, a timeout, or a
// network failure. With no key configured it refuses BEFORE any
// network call is attempted.
export async function callMuse(messages, { timeoutMs = 30_000 } = {}) {
  const { baseUrl, model, apiKey } = getProviderConfig();
  if (!apiKey) {
    throw new MuseApiError(
      "MODEL_API_KEY is not set — no live Muse API is configured; use the in-app Muse logic instead.",
      { code: "MUSE_NOT_CONFIGURED" },
    );
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(`${baseUrl}/v1/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model, messages }),
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    lastChecked = new Date().toISOString();
    lastError =
      err.name === "AbortError"
        ? `timeout after ${timeoutMs}ms`
        : `network error: ${err.message}`;
    throw new MuseApiError(`Muse API request failed: ${lastError}`, {
      code: err.name === "AbortError" ? "MUSE_TIMEOUT" : "MUSE_NETWORK_ERROR",
    });
  }
  clearTimeout(timer);
  lastChecked = new Date().toISOString();
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    lastError = `HTTP ${res.status}${detail ? `: ${detail.slice(0, 200)}` : ""}`;
    throw new MuseApiError(`Muse API returned HTTP ${res.status}`, {
      status: res.status,
      code: "MUSE_HTTP_ERROR",
    });
  }
  const data = await res.json().catch(() => null);
  const text = data?.choices?.[0]?.message?.content;
  if (typeof text !== "string" || !text.trim()) {
    lastError = "empty response (no text in choices[0].message.content)";
    throw new MuseApiError("Muse API returned no text.", { code: "MUSE_EMPTY_RESPONSE" });
  }
  lastError = null;
  return text;
}

// Graceful degradation: run the live fn; on ANY failure run the
// fallback instead (a function receiving the error, or a plain value).
// Callers use this so a missing key, a timeout, or a bad reply degrades
// to the deterministic in-app logic instead of failing the request.
export async function withFallback(fn, fallback) {
  try {
    return await fn();
  } catch (err) {
    return typeof fallback === "function" ? fallback(err) : fallback;
  }
}

// Pull a JSON object out of a model reply, tolerating ```json fences
// and surrounding prose. Throws on unparseable input so callers fall
// back to the in-app logic.
export function extractJson(text) {
  const fenced = String(text).match(/```(?:json)?\s*([\s\S]*?)```/);
  return JSON.parse((fenced ? fenced[1] : String(text)).trim());
}
