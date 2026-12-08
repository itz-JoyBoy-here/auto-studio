// Data deletion — request, check by confirmation code, confirm.
//
// Katran evidence (privacy policy, "How to delete your data", and the
// data-deletion page, fetched 2026-12-08):
//   "In Katran: open Connections and press Disconnect. This deletes
//   your access token right away."
//   "On Facebook: go to Settings and privacy, then Settings, then Apps
//   and websites, remove Katran and choose to delete your data. Meta
//   tells us and we delete your Instagram data and token. You get a
//   confirmation code you can check on our data deletion page."
//   "By email: write to [email protected] from your account
//   email and we delete everything within 30 days."
// (Katran's email is quoted here as evidence only — this project has
// no mailbox; the email route is a documented process, not a working
// inbox. See docs/FEATURES.md.)
//
// How it works here:
//   POST /api/data-deletion/request → a pending request with a
//     confirmation code (KAT-XXXXXX) and a 30-day expiry, stored in
//     data/deletion-requests.json (git-ignored).
//   GET /api/data-deletion/check?code=… → the request's status
//     (pending / completed / expired / not found).
//   POST /api/data-deletion/confirm { code } → deletes the user's
//     stored data: data/state.json, data/brains.json,
//     data/connections.json and data/renders/* — then marks the
//     request completed. The completed request record itself is KEPT
//     (in deletion-requests.json) as the record that the deletion
//     happened; everything else is gone.
//   Disconnect (src/connections.js) also deletes that connection's
//     token immediately — that is the in-app route, separate from a
//     full deletion request.
//
// SAFETY: confirmDeletion takes an explicit data dir, so tests (and
// any scratch verification) run it against a copy, never the live
// data. The server passes the real dir. Never call confirm on the
// live dir except when the user actually asks for their data deleted.

import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const defaultDataDir = join(dirname(fileURLToPath(import.meta.url)), "..", "data");

export const DELETION_EXPIRY_DAYS = 30;

function requestsFile(dir) {
  return join(dir, "deletion-requests.json");
}

export function loadRequests(dir = defaultDataDir) {
  const file = requestsFile(dir);
  if (!existsSync(file)) return [];
  try {
    const list = JSON.parse(readFileSync(file, "utf8"));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function saveRequests(list, dir = defaultDataDir) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(requestsFile(dir), JSON.stringify(list, null, 2));
}

function makeCode() {
  return `KAT-${randomBytes(3).toString("hex").toUpperCase()}`;
}

// Create a pending deletion request. Returns the request (including
// the code the user checks with).
export function requestDeletion(dir = defaultDataDir) {
  const now = new Date();
  const expires = new Date(now.getTime() + DELETION_EXPIRY_DAYS * 24 * 60 * 60 * 1000);
  const request = {
    code: makeCode(),
    status: "pending",
    createdAt: now.toISOString(),
    expiresAt: expires.toISOString(),
    completedAt: null,
    method: "in-app",
  };
  const list = loadRequests(dir);
  list.push(request);
  saveRequests(list, dir);
  return request;
}

function requestStatus(request, now = new Date()) {
  if (request.status === "completed") return "completed";
  if (new Date(request.expiresAt).getTime() < now.getTime()) return "expired";
  return "pending";
}

// Check a confirmation code. Returns { found, status, ... } — never
// throws for an unknown code.
export function checkDeletion(code, dir = defaultDataDir) {
  const request = loadRequests(dir).find((r) => r.code === code);
  if (!request) return { found: false, status: "not-found", code };
  return {
    found: true,
    status: requestStatus(request),
    code: request.code,
    createdAt: request.createdAt,
    expiresAt: request.expiresAt,
    completedAt: request.completedAt,
  };
}

// Confirm a pending, unexpired request: wipe the stored user data and
// mark the request completed. The completed request record is kept as
// the record of the deletion. Returns { ok } or { ok: false, error }.
export function confirmDeletion(code, dir = defaultDataDir) {
  const list = loadRequests(dir);
  const request = list.find((r) => r.code === code);
  if (!request) return { ok: false, error: "Unknown confirmation code." };
  const status = requestStatus(request);
  if (status === "completed") return { ok: false, error: "This deletion request is already completed." };
  if (status === "expired") return { ok: false, error: "This confirmation code has expired — request a new deletion." };

  const deleted = [];
  for (const name of ["state.json", "brains.json", "connections.json"]) {
    const file = join(dir, name);
    if (existsSync(file)) {
      rmSync(file, { force: true });
      deleted.push(name);
    }
  }
  const rendersDir = join(dir, "renders");
  if (existsSync(rendersDir)) {
    for (const entry of readdirSync(rendersDir)) rmSync(join(rendersDir, entry), { force: true, recursive: true });
    deleted.push("renders/*");
  }

  request.status = "completed";
  request.completedAt = new Date().toISOString();
  request.deleted = deleted;
  saveRequests(list, dir);
  return { ok: true, code, deleted, completedAt: request.completedAt };
}
