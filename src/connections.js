// Connections — the Connections page.
//
// Katran evidence (help page, "Link Instagram to a Facebook Page",
// fetched 2026-12-08):
//   "Open Connections, press Continue with Facebook, and select the
//   Page and the Instagram account when Facebook asks."
// and (homepage, "What Katran does on your account"):
//   "One button removes the connection and deletes your access token."
// (FAQ: "Your access token is deleted right away.")
//
// How it works here: there is NO real OAuth — no Facebook/Google
// sign-in exists in this project, so no real token can exist. A
// connection added here is a SIMULATED connection: it stores a
// clearly-labelled simulated token (never a real credential) so the
// rest of the app (cross-posting, autopilot) can be built and tested
// honestly. The UI and API say "simulated" everywhere; do not present
// a simulated connection as a real account link.
//
// Rules, mirroring Katran:
//   - one connection per (platform, NICHE) — a niche's destination
//     channels are its own Instagram account + YouTube channel
//     (see src/niches.js), so Finance can have its own Instagram
//     connection while Tech has another. Katran's model is one
//     Instagram account + one YouTube channel per account; here that
//     pair is per niche, which is how one installation runs many
//     pages: 15 source pages across 3 niches need 3 channel pairs,
//     not 15 logins.
//   - where to log in (real route, when real OAuth exists): the
//     Connections page, one connection per destination channel —
//     Instagram via "Continue with Facebook" (professional account
//     linked to a Facebook Page), YouTube via Google (add your
//     channel). Katran's words, homepage "How it works", fetched
//     2026-12-08. In this project the same form is simulated.
//   - pause: the connection stops receiving posts — autopilot
//     approvals and cross-posts skip paused connections (see
//     postablePlatformsForNiche and src/crosspost.js). Pausing one
//     niche's channel never blocks another niche's posts.
//   - disconnect: deletes the token IMMEDIATELY (token: null,
//     tokenDeletedAt set) and marks the connection disconnected.
//     The record itself is kept, showing the token is gone, so the
//     deletion is auditable.
//
// A connection without a niche (older data, or a caller that did not
// pass one) belongs to the "general" niche — never to a blank niche,
// and never silently to Finance.
//
// Storage: data/connections.json (git-ignored). File I/O lives here,
// like brains in src/brain.js; the logic is pure over the list.

import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { PLATFORM_SCOPES } from "./permissions.js";

const dataDir = join(dirname(fileURLToPath(import.meta.url)), "..", "data");
const connectionsFile = join(dataDir, "connections.json");

export const PLATFORMS = ["instagram", "youtube"];

export function loadConnections(dir = dataDir) {
  const file = join(dir, "connections.json");
  if (!existsSync(file)) return [];
  try {
    const list = JSON.parse(readFileSync(file, "utf8"));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function saveConnections(list, dir = dataDir) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "connections.json"), JSON.stringify(list, null, 2));
}

function simulatedToken() {
  return `simulated-token-${randomBytes(8).toString("hex")}`;
}

export function newConnection({ platform, accountName, pageName, niche = "general" }) {
  if (!PLATFORMS.includes(platform)) {
    throw new Error(`Unknown platform: ${platform} — use instagram or youtube.`);
  }
  if (!accountName || !String(accountName).trim()) {
    throw new Error("A connection needs an account / page name.");
  }
  const now = new Date().toISOString();
  return {
    id: `conn-${platform}-${niche}`,
    platform,
    // The niche this connection logs in: its destination channel.
    // A connection logs in ONE niche's channel (see src/niches.js) —
    // a finance reel goes to the finance channel, never to tech's.
    niche: String(niche || "general").trim() || "general",
    accountName: String(accountName).trim(),
    pageName: pageName ? String(pageName).trim() : null,
    status: "connected",
    // SIMULATED token — no real OAuth exists in this project. Never a
    // real credential; never present it as one.
    token: simulatedToken(),
    tokenSimulated: true,
    // Least-access scopes (src/permissions.js): an Instagram
    // connection grants profile + recent posts + posting approved
    // reels; a YouTube connection grants viewing the channel +
    // uploading Shorts. Nothing else — never DM or comment access.
    scopes: [...PLATFORM_SCOPES[platform]],
    createdAt: now,
    connectedAt: now,
    tokenDeletedAt: null,
  };
}

// Add a connection to the list. One per (platform, niche) — the
// same platform in another niche is a different channel and is
// allowed; the same platform in the same niche is a duplicate.
// Returns { ok, connection } or { ok: false, error }.
export function addConnection(list, input) {
  const platform = input?.platform;
  const niche = String(input?.niche || "general").trim() || "general";
  if (list.some((c) => c.platform === platform && (c.niche ?? "general") === niche && c.status !== "disconnected")) {
    return { ok: false, error: `A ${platform} connection for ${niche} already exists — disconnect it first.` };
  }
  // A disconnected record for the same (platform, niche) is
  // replaced: the old (token-less) record goes, the new connection
  // takes its place.
  const kept = list.filter((c) => !(c.platform === platform && (c.niche ?? "general") === niche));
  try {
    const connection = newConnection({ ...input, niche });
    kept.push(connection);
    return { ok: true, connection, list: kept };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export function findConnection(list, id) {
  return list.find((c) => c.id === id) ?? null;
}

// The connection for one (platform, niche) pair — the channel a reel
// from that niche would post to. Legacy records without a niche
// count as "general".
export function connectionFor(list, platform, niche = "general") {
  return list.find((c) => c.platform === platform && (c.niche ?? "general") === niche) ?? null;
}

export function pauseConnection(list, id) {
  const conn = findConnection(list, id);
  if (!conn) return { ok: false, error: "Connection not found." };
  if (conn.status === "disconnected") return { ok: false, error: "Connection is disconnected — reconnect it instead." };
  if (conn.status === "paused") return { ok: false, error: "Connection is already paused." };
  conn.status = "paused";
  conn.pausedAt = new Date().toISOString();
  return { ok: true, connection: conn };
}

export function resumeConnection(list, id) {
  const conn = findConnection(list, id);
  if (!conn) return { ok: false, error: "Connection not found." };
  if (conn.status !== "paused") return { ok: false, error: "Connection is not paused." };
  conn.status = "connected";
  delete conn.pausedAt;
  return { ok: true, connection: conn };
}

// Disconnect deletes the token RIGHT AWAY (Katran). The record stays,
// with status "disconnected" and token null, so the deletion is
// visible — but the token itself is gone.
export function disconnectConnection(list, id) {
  const conn = findConnection(list, id);
  if (!conn) return { ok: false, error: "Connection not found." };
  if (conn.status === "disconnected" && conn.token === null) {
    return { ok: false, error: "Connection is already disconnected." };
  }
  conn.status = "disconnected";
  conn.token = null;
  conn.tokenDeletedAt = new Date().toISOString();
  delete conn.pausedAt;
  return { ok: true, connection: conn };
}

// Which platforms may receive a post right now, for one niche.
// A (platform, niche) pair with NO connection record is postable
// (simulated): the whole app is simulated until real accounts exist,
// so an unconfigured channel behaves like a connected simulated one.
// A pair whose connection is paused or disconnected is NOT postable
// — pausing Finance's Instagram never blocks Tech's.
export function postablePlatformsForNiche(connections = [], niche = "general") {
  return PLATFORMS.filter((platform) => {
    const conn = connectionFor(connections, platform, niche);
    if (!conn) return true;
    return conn.status === "connected";
  });
}

// Which platforms may receive a post right now, across all niches:
// a platform is postable if it has no connection records at all, or
// at least one connected record in any niche. Used by the autopilot
// gate (it refuses only when there is nowhere to post at all); the
// per-niche decision at post time is postablePlatformsForNiche.
export function postablePlatforms(connections = []) {
  return PLATFORMS.filter((platform) => {
    const records = connections.filter((c) => c.platform === platform);
    if (!records.length) return true;
    return records.some((c) => c.status === "connected");
  });
}

// For the autopilot gate: true when at least one platform can still
// receive a post. If every configured connection is paused or
// disconnected, autopilot has nowhere to post and must not approve.
export function anyPostablePlatform(connections = []) {
  return postablePlatforms(connections).length > 0;
}
