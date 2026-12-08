import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ALLOWED_SCOPES,
  NEVER_SCOPES,
  PLATFORM_SCOPES,
  POST_SCOPE,
  canPostTo,
  assertScope,
  scopesForConnection,
  permissionsSummary,
} from "../src/permissions.js";
import { addConnection, newConnection } from "../src/connections.js";
import { qualityReview } from "../src/muse-ai.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// --- Scopes model ---

test("allowed and never scopes are disjoint, and each platform declares its scopes", () => {
  const allowed = new Set(ALLOWED_SCOPES.map((s) => s.scope));
  const never = new Set(NEVER_SCOPES.map((s) => s.scope));
  for (const s of never) assert.ok(!allowed.has(s), `${s} must not be both allowed and never`);
  assert.deepEqual(PLATFORM_SCOPES.instagram, ["read:profile", "read:posts", "post:approved-reels"]);
  assert.deepEqual(PLATFORM_SCOPES.youtube, ["youtube:view-channel", "youtube:upload-shorts"]);
  assert.equal(POST_SCOPE.instagram, "post:approved-reels");
  assert.equal(POST_SCOPE.youtube, "youtube:upload-shorts");
  // The never list covers DM / messaging / commenting / deleting.
  assert.ok(never.has("read:dm"));
  assert.ok(never.has("send:message"));
  assert.ok(never.has("comment"));
  assert.ok(never.has("delete:video"));
});

test("a new connection declares its platform's least-access scopes", () => {
  assert.deepEqual(newConnection({ platform: "instagram", accountName: "@a" }).scopes, PLATFORM_SCOPES.instagram);
  assert.deepEqual(newConnection({ platform: "youtube", accountName: "Chan" }).scopes, PLATFORM_SCOPES.youtube);
});

test("canPostTo enforces the post scope — missing scope means no post", () => {
  // No connection yet: simulated mode, postable (same rule as postablePlatforms).
  assert.equal(canPostTo(null, "instagram"), true);
  assert.equal(canPostTo(undefined, "youtube"), true);

  const { list } = addConnection([], { platform: "instagram", accountName: "@a" });
  const conn = list[0];
  assert.equal(canPostTo(conn, "instagram"), true);
  assert.equal(assertScope(conn, "instagram").ok, true);

  // Same connection, but with the post scope removed: posting is refused.
  const stripped = { ...conn, scopes: ["read:profile", "read:posts"] };
  assert.equal(canPostTo(stripped, "instagram"), false);
  const refused = assertScope(stripped, "instagram");
  assert.equal(refused.ok, false);
  assert.match(refused.reason, /post:approved-reels/);

  // Paused or disconnected: no post, whatever the scopes say.
  assert.equal(canPostTo({ ...conn, status: "paused" }, "instagram"), false);
  assert.equal(canPostTo({ ...conn, status: "disconnected" }, "instagram"), false);
  assert.deepEqual(scopesForConnection({ ...conn, status: "disconnected" }), []);
  // A connection created before scopes existed gets its platform defaults.
  assert.deepEqual(scopesForConnection({ platform: "youtube", status: "connected" }), PLATFORM_SCOPES.youtube);
});

test("permissionsSummary lists allowed vs never, per-connection scopes, and the guarantee", () => {
  const { list } = addConnection([], { platform: "youtube", accountName: "Chan" });
  const summary = permissionsSummary(list);
  assert.equal(summary.allowed.length, ALLOWED_SCOPES.length);
  assert.equal(summary.never.length, NEVER_SCOPES.length);
  assert.match(summary.guarantee, /never reads your DMs/i);
  assert.equal(summary.connections.length, 1);
  assert.deepEqual(summary.connections[0].scopes, PLATFORM_SCOPES.youtube);
  assert.equal(summary.connections[0].canPost, true);
  assert.equal(summary.simulated, true);
});

// --- No DM / comment access guarantee ---
//
// Honest test: it checks ROUTES and EXPORTS, not the mere presence
// of the words "DM" in explanatory text — the guarantee itself has to
// say "DMs" somewhere to be readable. What must not exist is any
// function or API route that implements DM / comment sending.

function sourceFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (entry.endsWith(".js") || entry.endsWith(".html")) out.push(path);
  }
  return out;
}

const FORBIDDEN_EXPORTS = [
  "sendMessage",
  "readDM",
  "readDirectMessage",
  "readDirectMessages",
  "postComment",
  "sendComment",
  "fetchDMs",
  "listMessages",
  "sendDirectMessage",
];

test("no DM or comment capability exists: no route, no exported function (src/ + public/)", () => {
  const files = [...sourceFiles(join(root, "src")), ...sourceFiles(join(root, "public"))];
  assert.ok(files.length > 10, "expected to scan the codebase");
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    // No API route for messages / comments / DMs.
    assert.ok(!/\/api\/(messages|comments|dm)\b/.test(text), `${file}: has a messages/comments/dm API route`);
    assert.ok(!/url\.pathname[^;]*(messages|comments)/.test(text), `${file}: routes on messages/comments`);
    // No exported function implementing DM / comment sending.
    for (const name of FORBIDDEN_EXPORTS) {
      assert.ok(
        !new RegExp(`export\\s+(function|const|async function)\\s+${name}\\b`).test(text),
        `${file}: exports forbidden capability ${name}`,
      );
      assert.ok(
        !new RegExp(`function\\s+${name}\\s*\\(`).test(text),
        `${file}: defines forbidden capability ${name}`,
      );
    }
  }
});

test("the Permissions UI states the no-DM / no-comment guarantee in plain words", () => {
  const html = readFileSync(join(root, "public", "index.html"), "utf8");
  assert.match(html, /never reads your direct messages/i);
  assert.match(html, /never sends messages or\s*\n?\s*comments as you/i);
  assert.match(html, /id="permissions"/);
  assert.match(html, /data-view-link="permissions"/);
});

// --- Originality (governance: topic + shape borrowed, footage never copied) ---

function originalDraft(overrides = {}) {
  const hook = "Your salary didn't shrink. Your money did.";
  return {
    id: "draft-@financewala:salary",
    pickId: "@financewala:salary",
    title: "Why your salary feels smaller every year",
    page: "@financewala",
    hook,
    script: `${hook} This is about: Why your salary feels smaller every year. The problem in one line.`,
    captions: { lines: [{ start: 0, end: 5, text: "Your salary didn't shrink." }] },
    durationS: 50,
    ...overrides,
  };
}

test("originality passes a normal draft and records the source as inspiration only", () => {
  const q = qualityReview(originalDraft());
  assert.equal(q.originality.pass, true);
  assert.equal(q.originality.inspirationOnly, true);
  assert.equal(q.originality.sourceId, "@financewala:salary");
  assert.equal(q.originality.sourceUrl, null);
  assert.equal(q.blocked, false);
  assert.ok(q.checks.some((c) => c.id === "originality" && c.pass === true));
  // A recorded source URL is carried through as the inspiration link.
  const withUrl = qualityReview(originalDraft({ sourceUrl: "https://example.com/reel/1", sourceId: "reel-1" }));
  assert.equal(withUrl.originality.sourceUrl, "https://example.com/reel/1");
  assert.equal(withUrl.originality.sourceId, "reel-1");
  assert.equal(withUrl.originality.pass, true);
});

test("originality BLOCKS a draft whose script is only the source title repeated", () => {
  const q = qualityReview(
    originalDraft({
      hook: "Why your salary feels smaller every year",
      script: "Why your salary feels smaller every year",
    }),
  );
  assert.equal(q.originality.pass, false);
  assert.equal(q.blocked, true);
  assert.ok(q.reasons.some((r) => r.includes("only repeats the source title")));
});

test("originality fails when the script is empty", () => {
  const q = qualityReview(originalDraft({ script: "" }));
  assert.equal(q.originality.pass, false);
  assert.equal(q.blocked, true);
  assert.ok(q.checks.some((c) => c.id === "originality" && c.pass === false));
});
