// Live server-route smoke test for the caption-style PATCH route.
//
// Why this test boots a real server: the two bugs it guards against
// (a ReferenceError on an undefined variable, and an "Unknown lifecycle
// event" throw from addHistory) both failed SILENTLY — the request
// handler's promise rejected, no response was ever sent, and the
// client just hung. Unit tests of the pieces (validateCaptionStyle,
// addHistory) pass while the wired route hangs, so only a real
// request through the real server catches it.
//
// The server runs from a throwaway copy in the OS temp dir on a test
// port, so the real data/ is never touched. FFmpeg is not needed:
// the PATCH route is exercised, and the render guard (409) is checked
// right after starting a render, without waiting for it to finish.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, rmSync as rm } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 3471;
const BASE = `http://localhost:${PORT}`;

async function waitFor(fn, { tries = 50, ms = 200 } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (err) {
      last = err;
      await new Promise((r) => setTimeout(r, ms));
    }
  }
  throw last;
}

test("PATCH /api/drafts/:id/caption-style stores a validated style (live server)", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "picks-studio-routes-"));
  cpSync(ROOT, dir, {
    recursive: true,
    filter: (src) => !src.includes(`${dir}/.git`) && !src.endsWith("/data/renders") && !src.includes("/.git"),
  });
  // Fresh state: the copy's data/ seeds stay, the live files go.
  rm(join(dir, "data", "state.json"), { force: true });
  rm(join(dir, "data", "brains.json"), { force: true });
  rm(join(dir, "data", "connections.json"), { force: true });

  const child = spawn("node", ["src/server.js"], {
    cwd: dir,
    env: { ...process.env, PORT: String(PORT) },
    detached: true,
    stdio: "ignore",
  });
  t.after(() => {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      child.kill("SIGKILL");
    }
    rmSync(dir, { recursive: true, force: true });
  });

  // Wait until the first-boot make has produced drafts.
  const drafts = await waitFor(async () => {
    const r = await fetch(`${BASE}/api/drafts`);
    assert.equal(r.status, 200);
    const body = await r.json();
    assert.ok(body.drafts.length > 0, "expected drafts after first boot");
    return body.drafts;
  });
  const draft = drafts[0];

  // Invalid size and colour must be clamped/fallback, not rejected:
  // the editor sends whatever the form holds.
  const patch = await fetch(
    `${BASE}/api/drafts/${encodeURIComponent(draft.id)}/caption-style`,
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ styleId: "neon", size: 200, textColor: "#zzzzzz" }),
    },
  );
  assert.equal(patch.status, 200, "PATCH must answer, not hang");
  const patched = await patch.json();
  assert.equal(patched.captionStyle.styleId, "neon");
  assert.equal(patched.captionStyle.size, 120, "size clamped to the 32–120 range");
  assert.equal(patched.captionStyle.textColor, "#EFFF43", "bad colour falls back to the preset");

  // Stored on the draft, with a history entry — the route must not
  // throw on the lifecycle event.
  const after = await (await fetch(`${BASE}/api/drafts`)).json();
  const stored = after.drafts.find((d) => d.id === draft.id);
  assert.equal(stored.captionStyle.styleId, "neon");
  assert.ok(
    (stored.history ?? []).some((h) => h.event === "caption-style"),
    "caption-style change recorded in draft history",
  );

  // Unknown draft: 404, not a hang.
  const missing = await fetch(`${BASE}/api/drafts/no-such-draft/caption-style`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ styleId: "clean" }),
  });
  assert.equal(missing.status, 404);

  // A style change while a render runs is refused, not queued behind it.
  const render = await fetch(`${BASE}/api/drafts/${encodeURIComponent(draft.id)}/render`, { method: "POST" });
  assert.equal(render.status, 202);
  const busy = await fetch(`${BASE}/api/drafts/${encodeURIComponent(draft.id)}/caption-style`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ styleId: "clean" }),
  });
  assert.equal(busy.status, 409);
});
