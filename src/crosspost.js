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
import { postablePlatformsForNiche, connectionFor, PLATFORMS } from "./connections.js";
import { channelFor, nicheLabel } from "./niches.js";
import { assertScope } from "./permissions.js";
import { addHistory } from "./lifecycle.js";

// --- YouTube Shorts upload settings (per-draft, on the YouTube
// cross-post record) ---
//
// Katran evidence (privacy policy, "YouTube", fetched 2026-12-08):
// approved reels are "uploaded as YouTube Shorts on your channel
// with the title, description, visibility and audience setting you
// choose (scheduled and autopilot uploads use your saved visibility)".
// Visibility defaults to "unlisted" here — the Unlisted-first rule:
// nothing goes public until its checks are clean. The upload itself
// stays simulated — no real upload exists in this project.

export const YOUTUBE_VISIBILITIES = ["unlisted", "public", "private"];
export const DEFAULT_YOUTUBE_VISIBILITY = "unlisted";

export function defaultYouTubeSettings(copy) {
  return {
    title: copy?.title ?? "",
    description: copy?.description ?? "",
    visibility: DEFAULT_YOUTUBE_VISIBILITY,
    madeForKids: false,
  };
}

export function validateYouTubeSettings(patch) {
  if (patch.visibility !== undefined && !YOUTUBE_VISIBILITIES.includes(patch.visibility)) {
    return { ok: false, error: `Unknown visibility "${patch.visibility}" — use unlisted, public or private.` };
  }
  if (patch.madeForKids !== undefined && typeof patch.madeForKids !== "boolean") {
    return { ok: false, error: "madeForKids must be true or false." };
  }
  if (patch.title !== undefined && typeof patch.title !== "string") {
    return { ok: false, error: "title must be a string." };
  }
  if (patch.description !== undefined && typeof patch.description !== "string") {
    return { ok: false, error: "description must be a string." };
  }
  return { ok: true };
}

// Update a YouTube cross-post record's upload settings BEFORE it is
// posted. Only while status is "scheduled" — once simulated-posted
// the settings are locked (refuse). Returns { ok, record } or
// { ok: false, error }. Pure: mutates the record in place.
export function updateYouTubeSettings(record, patch) {
  if (!record || record.platform !== "youtube") {
    return { ok: false, error: "Only a YouTube cross-post record has upload settings." };
  }
  if (record.status !== "scheduled") {
    return { ok: false, error: `YouTube settings can only change while the upload is scheduled — this record is ${record.status}.` };
  }
  const valid = validateYouTubeSettings(patch ?? {});
  if (!valid.ok) return valid;
  record.settings = { ...(record.settings ?? defaultYouTubeSettings(record.copy)), ...patch };
  return { ok: true, record };
}

export function ensurePosted(state) {
  if (!Array.isArray(state.posted)) state.posted = [];
  return state.posted;
}

// Create the cross-post records for a draft that has just been
// approved (scheduledFor set) or posted now. opts: { scheduledFor
// (null for post-now), connections (default [] — no connections yet
// means both platforms are postable, simulated) }.
// Returns the records created (or already existing) for this draft.
//
// The destination is decided by the draft's NICHE (see
// src/niches.js): a finance draft goes to the finance channels,
// a tech draft to the tech channels — never to another niche's
// channel. Each record carries its niche and destination channel
// name, so the Posted page shows where a reel went. A paused or
// disconnected channel for that niche is skipped visibly, per
// niche — pausing Finance never blocks Tech.
export function createCrossPostsForDraft(state, draft, { scheduledFor = null, connections = [] } = {}) {
  const posted = ensurePosted(state);
  const niche = draft.niche ?? "general";
  const postable = postablePlatformsForNiche(connections, niche);
  const now = new Date().toISOString();
  const created = [];

  for (const platform of PLATFORMS) {
    const existing = posted.find((r) => r.draftId === draft.id && r.platform === platform);
    if (existing) {
      created.push(existing);
      continue;
    }
    const copy = platformCopy(draft, platform);
    const channel = channelFor(niche, platform);
    if (!postable.includes(platform)) {
      const conn = connectionFor(connections, platform, niche);
      const record = {
        id: `post-${draft.id}-${platform}`,
        draftId: draft.id,
        title: draft.title,
        platform,
        niche,
        channel,
        status: "skipped",
        reason:
          conn?.status === "paused"
            ? `Connection paused — ${nicheLabel(niche)} ${platform} (${channel}) skipped for this niche.`
            : `No connected account for ${nicheLabel(niche)} ${platform} (${channel}) — cross-post skipped.`,
        scheduledFor: scheduledFor ?? null,
        postedAt: null,
        copy,
        simulated: true,
        createdAt: now,
      };
      if (platform === "youtube") record.settings = defaultYouTubeSettings(copy);
      posted.push(record);
      created.push(record);
      continue;
    }
    // Least-access scope check: a connected account without the
    // platform's post scope yields a skipped record with the reason,
    // never a post — even though the connection is "connected".
    const conn = connectionFor(connections, platform, niche);
    const scope = assertScope(conn, platform);
    if (!scope.ok) {
      const record = {
        id: `post-${draft.id}-${platform}`,
        draftId: draft.id,
        title: draft.title,
        platform,
        niche,
        channel,
        status: "skipped",
        reason: scope.reason,
        scheduledFor: scheduledFor ?? null,
        postedAt: null,
        copy,
        simulated: true,
        createdAt: now,
      };
      if (platform === "youtube") record.settings = defaultYouTubeSettings(copy);
      posted.push(record);
      created.push(record);
      continue;
    }
    const record = {
      id: `post-${draft.id}-${platform}`,
      draftId: draft.id,
      title: draft.title,
      platform,
      niche,
      channel,
      status: scheduledFor ? "scheduled" : "simulated-posted",
      reason: null,
      scheduledFor: scheduledFor ?? null,
      postedAt: scheduledFor ? null : now,
      copy,
      // Simulated until real accounts exist: nothing was uploaded.
      simulated: true,
      createdAt: now,
    };
    if (platform === "youtube") record.settings = defaultYouTubeSettings(copy);
    posted.push(record);
    created.push(record);
  }

  addHistory(draft, "cross-posted", `Cross-post records created for ${created.map((r) => `${r.platform} (${r.status})`).join(", ")} — ${nicheLabel(niche)} → ${created.map((r) => r.channel).filter(Boolean).join(" + ")}.`);
  return created;
}

// At a posting time, mark the records scheduled for that slot as
// (simulated-)posted. Called by the scheduler tick for each due slot.
// Returns the records it marked.
//
// The owning draft goes live with its slot: a draft still "approved"
// becomes "posted-now" with a lifecycle "posted" event, so the
// dashboard count, the Muse insights note and
// GET /api/drafts/:id/history all agree the draft is posted. Only
// drafts currently "approved" — a draft the user rejected (or
// already posted) after scheduling is left alone.
export function markScheduledCrossPostsPosted(state, postingTime) {
  const posted = ensurePosted(state);
  const now = new Date().toISOString();
  const marked = [];
  const draftIds = new Set();
  for (const record of posted) {
    if (record.status === "scheduled" && record.scheduledFor === postingTime) {
      record.status = "simulated-posted";
      record.postedAt = now;
      marked.push(record);
      draftIds.add(record.draftId);
    }
  }
  for (const draftId of draftIds) {
    const draft = (state.drafts ?? []).find((d) => d.id === draftId);
    if (draft && draft.status === "approved") {
      draft.status = "posted-now";
      addHistory(draft, "posted", `Posted at ${postingTime} (simulated — no real posting yet).`);
    }
  }
  return marked;
}

export function postedForDraft(state, draftId) {
  return ensurePosted(state).filter((r) => r.draftId === draftId);
}
