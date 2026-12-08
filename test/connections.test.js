import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  loadConnections,
  saveConnections,
  addConnection,
  pauseConnection,
  resumeConnection,
  disconnectConnection,
  postablePlatforms,
  anyPostablePlatform,
  newConnection,
} from "../src/connections.js";

function scratchDir() {
  return mkdtempSync(join(tmpdir(), "picks-connections-"));
}

test("adding a connection stores a SIMULATED token, never a real one", () => {
  const list = [];
  const res = addConnection(list, { platform: "instagram", accountName: "@financewala", pageName: "Finance Wala" });
  assert.equal(res.ok, true);
  assert.equal(res.connection.platform, "instagram");
  assert.equal(res.connection.status, "connected");
  assert.match(res.connection.token, /^simulated-token-/);
  assert.equal(res.connection.tokenSimulated, true);
  assert.equal(res.connection.tokenDeletedAt, null);
});

test("one connection per (platform, niche) — a second instagram in the same niche is refused", () => {
  const first = addConnection([], { platform: "instagram", accountName: "@a" });
  assert.equal(first.ok, true);
  const second = addConnection(first.list, { platform: "instagram", accountName: "@b" });
  assert.equal(second.ok, false);
  assert.match(second.error, /already exists/);
  // Unknown platform and missing name are refused too.
  assert.equal(addConnection([], { platform: "tiktok", accountName: "@a" }).ok, false);
  assert.equal(addConnection([], { platform: "youtube", accountName: "  " }).ok, false);
});

test("pause / resume round-trips, and pausing removes the platform from postable", () => {
  const { list } = addConnection([], { platform: "instagram", accountName: "@a" });
  const withYt = addConnection(list, { platform: "youtube", accountName: "Chan" }).list;
  assert.deepEqual(postablePlatforms(withYt), ["instagram", "youtube"]);
  assert.equal(anyPostablePlatform(withYt), true);

  const paused = pauseConnection(withYt, "conn-instagram-general");
  assert.equal(paused.ok, true);
  assert.equal(paused.connection.status, "paused");
  assert.deepEqual(postablePlatforms(withYt), ["youtube"]);
  assert.equal(anyPostablePlatform(withYt), true); // youtube still postable

  assert.equal(pauseConnection(withYt, "conn-instagram-general").ok, false); // already paused
  const resumed = resumeConnection(withYt, "conn-instagram-general");
  assert.equal(resumed.ok, true);
  assert.equal(resumed.connection.status, "connected");
  assert.deepEqual(postablePlatforms(withYt), ["instagram", "youtube"]);
  assert.equal(resumeConnection(withYt, "conn-instagram-general").ok, false); // not paused
});

test("disconnect deletes the token IMMEDIATELY and keeps an auditable record", () => {
  const { list } = addConnection([], { platform: "youtube", accountName: "Chan" });
  const tokenBefore = list[0].token;
  assert.ok(tokenBefore);
  const res = disconnectConnection(list, "conn-youtube-general");
  assert.equal(res.ok, true);
  assert.equal(res.connection.status, "disconnected");
  assert.equal(res.connection.token, null);
  assert.ok(res.connection.tokenDeletedAt);
  assert.deepEqual(postablePlatforms(list), ["instagram"]); // youtube no longer postable
  // Disconnecting again is refused; pausing a disconnected one is refused.
  assert.equal(disconnectConnection(list, "conn-youtube-general").ok, false);
  assert.equal(pauseConnection(list, "conn-youtube-general").ok, false);
  // A new connection for the same platform replaces the dead record.
  const again = addConnection(list, { platform: "youtube", accountName: "Chan 2" });
  assert.equal(again.ok, true);
  assert.ok(again.connection.token);
  assert.notEqual(again.connection.token, tokenBefore);
});

test("all connections paused means autopilot has nowhere to post", () => {
  const { list } = addConnection([], { platform: "instagram", accountName: "@a" });
  const both = addConnection(list, { platform: "youtube", accountName: "Chan" }).list;
  pauseConnection(both, "conn-instagram-general");
  pauseConnection(both, "conn-youtube-general");
  assert.deepEqual(postablePlatforms(both), []);
  assert.equal(anyPostablePlatform(both), false);
  // With NO connections at all, both platforms are postable (simulated).
  assert.deepEqual(postablePlatforms([]), ["instagram", "youtube"]);
  assert.equal(anyPostablePlatform([]), true);
});

test("connections persist to disk and load back", () => {
  const dir = scratchDir();
  try {
    assert.deepEqual(loadConnections(dir), []);
    const { list } = addConnection([], { platform: "instagram", accountName: "@a" });
    saveConnections(list, dir);
    const loaded = loadConnections(dir);
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].accountName, "@a");
    assert.match(loaded[0].token, /^simulated-token-/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("newConnection validates its input", () => {
  assert.throws(() => newConnection({ platform: "tiktok", accountName: "@a" }), /Unknown platform/);
  assert.throws(() => newConnection({ platform: "instagram", accountName: "" }), /needs an account/);
});
