import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, existsSync, readFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  requestDeletion,
  checkDeletion,
  confirmDeletion,
  DELETION_EXPIRY_DAYS,
} from "../src/data-deletion.js";

// All data-deletion tests run against a SCRATCH directory — never the
// live data/ dir. confirmDeletion wipes state/brains/connections/
// renders inside the dir it is given.
function scratchDir() {
  const dir = mkdtempSync(join(tmpdir(), "picks-deletion-"));
  writeFileSync(join(dir, "state.json"), JSON.stringify({ drafts: [{ id: "d1" }] }));
  writeFileSync(join(dir, "brains.json"), JSON.stringify({ designer: {} }));
  writeFileSync(join(dir, "connections.json"), JSON.stringify([{ id: "conn-instagram", token: "simulated-token-x" }]));
  return dir;
}

test("request creates a pending code with a 30-day expiry; check finds it", () => {
  const dir = scratchDir();
  try {
    assert.equal(DELETION_EXPIRY_DAYS, 30);
    const req = requestDeletion(dir);
    assert.match(req.code, /^KAT-[0-9A-F]{6}$/);
    assert.equal(req.status, "pending");
    const created = new Date(req.createdAt).getTime();
    const expires = new Date(req.expiresAt).getTime();
    assert.equal(Math.round((expires - created) / 86400000), 30);
    const check = checkDeletion(req.code, dir);
    assert.equal(check.found, true);
    assert.equal(check.status, "pending");
    // Unknown codes are not found, never an exception.
    assert.deepEqual(checkDeletion("KAT-000000", dir), { found: false, status: "not-found", code: "KAT-000000" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("confirm deletes state, brains, connections and renders — and records the deletion", () => {
  const dir = scratchDir();
  try {
    const renders = join(dir, "renders");
    writeFileSync(join(dir, "state.json"), "{}");
    mkdirSync(renders, { recursive: true });
    writeFileSync(join(renders, "clip.mp4"), "fake");
    const req = requestDeletion(dir);
    const res = confirmDeletion(req.code, dir);
    assert.equal(res.ok, true);
    assert.equal(existsSync(join(dir, "state.json")), false);
    assert.equal(existsSync(join(dir, "brains.json")), false);
    assert.equal(existsSync(join(dir, "connections.json")), false);
    assert.equal(existsSync(join(renders, "clip.mp4")), false);
    assert.deepEqual(res.deleted.sort(), ["brains.json", "connections.json", "renders/*", "state.json"]);
    // The completed request record is KEPT as the record of deletion.
    const check = checkDeletion(req.code, dir);
    assert.equal(check.status, "completed");
    assert.ok(check.completedAt);
    // Confirming again is refused.
    assert.equal(confirmDeletion(req.code, dir).ok, false);
    // The requests file itself survives (it holds the record).
    assert.ok(existsSync(join(dir, "deletion-requests.json")));
    assert.match(readFileSync(join(dir, "deletion-requests.json"), "utf8"), /completed/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("confirm refuses unknown and expired codes", () => {
  const dir = scratchDir();
  try {
    assert.equal(confirmDeletion("KAT-NOPE00", dir).ok, false);
    const req = requestDeletion(dir);
    // Backdate the expiry to force expiry.
    const list = JSON.parse(readFileSync(join(dir, "deletion-requests.json"), "utf8"));
    list[0].expiresAt = new Date(Date.now() - 1000).toISOString();
    writeFileSync(join(dir, "deletion-requests.json"), JSON.stringify(list));
    const res = confirmDeletion(req.code, dir);
    assert.equal(res.ok, false);
    assert.match(res.error, /expired/);
    // Nothing was wiped: the state file is still there.
    assert.equal(existsSync(join(dir, "state.json")), true);
    assert.equal(checkDeletion(req.code, dir).status, "expired");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
