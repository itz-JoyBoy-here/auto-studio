// Permissions — the least-access scopes model.
//
// Katran evidence (homepage, "What Katran does on your account",
// fetched 2026-12-08):
//   "Katran asks for the least access it needs, and you can remove
//   it at any time."
// Reads: "Your profile and recent posts — Username, profile picture
// and recent posts, so you can see what's live on your Posted page."
// (Allowed). Posts: "Reels you approve, or autopilot approves."
// (Allowed). DMs: "Katran doesn't read your DMs, send messages or
// comment as you." (Never). Undo: "Disconnect any time — One button
// removes the connection and deletes your access token."
// Privacy policy: "We don't read your direct messages, we don't
// send messages or comments as you, and we don't sell or share your
// data with advertisers."
// YouTube (privacy): "You give Katran two permissions: to view your
// YouTube account and to upload videos."
//
// This module is the single source of truth for what this app may
// and may never do. Every connection declares its granted scopes;
// posting paths enforce them (see canPostTo / assertScope, used by
// src/crosspost.js and the approve / post-now / autopilot paths in
// src/server.js). Nothing in this project implements DM or comment
// access at all — the "never" list below is a guarantee, not a
// permission waiting to be granted; test/permissions.test.js pins
// that no route or exported function implements it.
//
// Pure functions over plain data; no I/O here.

export const ALLOWED_SCOPES = [
  { scope: "read:profile", label: "Read profile", detail: "Username, profile picture — so you can see which account is connected." },
  { scope: "read:posts", label: "Read recent posts", detail: "Recent posts — so you can see what's live on your Posted page." },
  { scope: "post:approved-reels", label: "Post approved reels (Instagram)", detail: "Only reels you approve, or autopilot approves — nothing else is ever posted." },
  { scope: "youtube:view-channel", label: "View YouTube channel", detail: "Channel name, channel ID, avatar and subscriber count — so you can see which channel is connected." },
  { scope: "youtube:upload-shorts", label: "Upload YouTube Shorts", detail: "Only the reels you approve (or autopilot approves), uploaded as YouTube Shorts with the title, description, visibility and audience setting you choose." },
];

// Capabilities this app NEVER has — and never asks for. These are
// not scopes a connection could grant; no code in this project
// implements them (see test/permissions.test.js).
export const NEVER_SCOPES = [
  { scope: "read:dm", label: "Read direct messages", detail: "Never — the app does not read your DMs." },
  { scope: "send:message", label: "Send messages", detail: "Never — the app does not send messages as you." },
  { scope: "comment", label: "Comment as you", detail: "Never — the app does not comment as you." },
  { scope: "delete:video", label: "Delete or change your videos", detail: "Never — the app never deletes or changes your other videos, comments or settings." },
];

export const PLATFORM_SCOPES = {
  instagram: ["read:profile", "read:posts", "post:approved-reels"],
  youtube: ["youtube:view-channel", "youtube:upload-shorts"],
};

// The scope a post to a platform requires.
export const POST_SCOPE = {
  instagram: "post:approved-reels",
  youtube: "youtube:upload-shorts",
};

// Scopes a connection currently grants. A connection with no stored
// scopes field (created before scopes existed) gets its platform's
// default set. A disconnected connection grants nothing — disconnect
// deletes the token right away, so there is nothing left to grant.
export function scopesForConnection(connection) {
  if (!connection) return [];
  if (connection.status === "disconnected") return [];
  if (Array.isArray(connection.scopes)) return [...connection.scopes];
  return [...(PLATFORM_SCOPES[connection.platform] ?? [])];
}

// Can this connection post to this platform? True only when the
// connection is connected AND grants the platform's post scope.
// A missing connection (no account configured yet) is postable in
// simulated mode — the whole app is simulated until real accounts
// exist, so an unconfigured platform behaves like a connected
// simulated one (same rule as postablePlatforms in connections.js).
export function canPostTo(connection, platform) {
  if (!connection) return true;
  if (connection.status !== "connected") return false;
  return scopesForConnection(connection).includes(POST_SCOPE[platform]);
}

// Same check, as a result object with the reason — for callers that
// need to say why a post was skipped.
export function assertScope(connection, platform) {
  if (!connection) return { ok: true, simulated: true, reason: null };
  if (connection.status !== "connected") {
    return { ok: false, reason: `Connection ${connection.status} — posting to ${platform} is paused until it is connected again.` };
  }
  if (!scopesForConnection(connection).includes(POST_SCOPE[platform])) {
    return {
      ok: false,
      reason: `Missing required scope "${POST_SCOPE[platform]}" — this connection cannot post to ${platform}.`,
    };
  }
  return { ok: true, reason: null };
}

// Full capability list for GET /api/permissions: what the app can do,
// what it never does, and each connection's granted scopes.
export function permissionsSummary(connections = []) {
  return {
    allowed: ALLOWED_SCOPES,
    never: NEVER_SCOPES,
    guarantee:
      "Least access only: the app reads your profile and recent posts, posts only reels you (or autopilot) approve, never reads your DMs, never sends messages or comments as you, and never deletes or changes your other videos. Disconnect any time — one button removes the connection and deletes your access token.",
    connections: connections.map((c) => ({
      id: c.id,
      platform: c.platform,
      accountName: c.accountName,
      status: c.status,
      scopes: scopesForConnection(c),
      canPost: canPostTo(c, c.platform),
      tokenDeleted: c.token === null,
    })),
    simulated: true,
    note: "Simulated connections — no real OAuth exists in this project; scopes are declared on simulated connections, never real credentials.",
  };
}
