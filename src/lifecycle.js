// Draft lifecycle — an append-only history per draft.
//
// Katran's privacy policy: "Your drafts and what happened to each one
// (approved, posted, failed) — To show your Drafts and avoid posting
// twice." This module is that record: every draft carries history[],
// an append-only list of { event, at, detail }. The history is the
// audit source that stops double-posting — posting an already-posted
// draft is rejected (the API route checks status AND history).
//
// Events: created, approved, posted, rejected, failed, rendered,
// regenerated, autopilot-approved, cross-posted. Pure functions over the draft
// object; no I/O — persistence is the store's job.

export const LIFECYCLE_EVENTS = [
  "created",
  "approved",
  "posted",
  "rejected",
  "failed",
  "rendered",
  "regenerated",
  "caption-style",
  "autopilot-approved",
  "cross-posted",
];

export function ensureHistory(draft) {
  if (!Array.isArray(draft.history)) draft.history = [];
  return draft.history;
}

export function addHistory(draft, event, detail) {
  if (!LIFECYCLE_EVENTS.includes(event)) {
    throw new Error(`Unknown lifecycle event: ${event}`);
  }
  const history = ensureHistory(draft);
  const entry = { event, at: new Date().toISOString() };
  if (detail !== undefined) entry.detail = detail;
  history.push(entry);
  return entry;
}

// Has this draft already been posted (by any path)? The audit source
// for the double-post guard. ONLY a "posted" event counts: a
// "cross-posted" event is also written when cross-post records are
// merely SCHEDULED at approve time, so counting it made an
// approved-not-posted draft report posted: true. The status check in
// the API route (draft.status !== "waiting") is the second half of
// the guard, so narrowing this cannot let a double-post through.
export function hasPosted(draft) {
  return ensureHistory(draft).some((e) => e.event === "posted");
}

export function historyFor(draft) {
  return [...ensureHistory(draft)];
}
