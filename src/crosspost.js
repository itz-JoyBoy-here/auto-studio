// Cross-posting + the Posted page.
//
// Katran evidence (homepage, "A week on autopilot", fetched
// 2026-12-08):
//   "Each reel goes to Instagram and YouTube Shorts together."
// and (homepage, "How it works"):
//   "Katran posts the reel to Instagram and, if your channel is
//   connected, as a YouTube Short. Both show on your Posted page
//   with a link."
//
// How it works here: NOTHING is really uploaded — there is no real
// posting integration and no real account. When a draft is posted
// (post-now) or approved for a posting time (autopilot or manual
// approve), this module creates one cross-post record per platform
// (Instagram Reels + YouTube Shorts) in state.posted[], each with its
// own status, scheduled/posted time, and platform-specific copy from
// the Muse AI layer (src/muse-ai.js platformCopy). Every record is
// labelled simulated until real accounts exist.
//
// Status flow, honestly labelled:
//   - post-now  → both postable platforms get a record with status
//     "simulated-posted" and postedAt now (nothing was really posted).
//   - approve   → both postable platforms get a record with status
//     "scheduled" and scheduledFor the posting time; the scheduler
//     marks it "simulated-posted" when that posting time arrives
//     (markScheduledCrossPostsPosted).
//   - a paused/disconnected platform gets a record with status
//     "skipped" and the reason — the record exists so the skip is
//     visible, not silent.
//
// Pure functions over state; the caller owns saving state. Idempotent:
// calling twice for the same draft + platform creates nothing new.

import { platformCopy } from "./muse-ai.js";
import { postablePlatforms, PLATFORMS } from "./connections.js";
import { addHistory } from "./lifecycle.js";

export function ensurePosted(state) {
  if (!Array.isArray(state.posted)) state.posted = [];
  return state.posted;
}

// Create the cross-post records for a draft that has just been
// approved (scheduledFor set) or posted now. opts: { scheduledFor
// (null for post-now), connections (default [] — no connections yet
// means both platforms are postable, simulated) }.
// Returns the records created (or already existing) for this draft.
export function createCrossPostsForDraft(state, draft, { scheduledFor = null, connections = [] } = {}) {
  const posted = ensurePosted(state);
  const postable = postablePlatforms(connections);
  const now = new Date().toISOString();
  const created = [];

  for (const platform of PLATFORMS) {
    const existing = posted.find((r) => r.draftId === draft.id && r.platform === platform);
    if (existing) {
      created.push(existing);
      continue;
    }
    const copy = platformCopy(draft, platform);
    if (!postable.includes(platform)) {
      const conn = connections.find((c) => c.platform === platform);
      const record = {
        id: `post-${draft.id}-${platform}`,
        draftId: draft.id,
        title: draft.title,
        platform,
        status: "skipped",
        reason:
          conn?.status === "paused"
            ? "Connection paused — cross-post skipped for this platform."
            : "No connected account for this platform — cross-post skipped.",
        scheduledFor: scheduledFor ?? null,
        postedAt: null,
        copy,
        simulated: true,
        createdAt: now,
      };
      posted.push(record);
      created.push(record);
      continue;
    }
    const record = {
      id: `post-${draft.id}-${platform}`,
      draftId: draft.id,
      title: draft.title,
      platform,
      status: scheduledFor ? "scheduled" : "simulated-posted",
      reason: null,
      scheduledFor: scheduledFor ?? null,
      postedAt: scheduledFor ? null : now,
      copy,
      // Simulated until real accounts exist: nothing was uploaded.
      simulated: true,
      createdAt: now,
    };
    posted.push(record);
    created.push(record);
  }

  addHistory(draft, "cross-posted", `Cross-post records created for ${created.map((r) => `${r.platform} (${r.status})`).join(", ")}.`);
  return created;
}

// At a posting time, mark the records scheduled for that slot as
// (simulated-)posted. Called by the scheduler tick for each due slot.
// Returns the records it marked.
export function markScheduledCrossPostsPosted(state, postingTime) {
  const posted = ensurePosted(state);
  const now = new Date().toISOString();
  const marked = [];
  for (const record of posted) {
    if (record.status === "scheduled" && record.scheduledFor === postingTime) {
      record.status = "simulated-posted";
      record.postedAt = now;
      marked.push(record);
    }
  }
  return marked;
}

export function postedForDraft(state, draftId) {
  return ensurePosted(state).filter((r) => r.draftId === draftId);
}
