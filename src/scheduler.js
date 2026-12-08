// In-process scheduler — pure decision functions + one async tick.
//
// What it does, given (state, config, now):
//   - daily pick once a day, at/after config.dailyPickTime ("06:00",
//     Katran's pick time), never twice in one day;
//   - autopilot approval at each configured posting time (13:00 /
//     19:30), only inside a small window after the slot, never twice
//     for the same slot.
//
// Design: the decision functions (isPickDue, duePostingTimes) are pure
// — no I/O, no timers — so tests drive them with fake times. The tick
// (runSchedulerTick) does the async work through injected hooks, so
// tests can use fakes; the server passes the real runMake and
// approveNextAtPostingTime. The tick never reads or writes files
// itself — the server owns loadState/saveState around it.
//
// Honest limit: this scheduler only runs while the server runs. Stop
// the server and no pick or approval fires; on restart the tick runs
// shortly after startup and catches up only inside the due window
// (see postDueWindowMs) — a slot missed by hours is skipped, not
// back-filled.
//
// Bookkeeping lives in state.scheduler (JSON-safe, persisted with the
// rest of state; see src/store.js defaultState):
//   { lastPickDate: "2026-12-08", handledPosts: { "2026-12-08T13:00": true } }
import { runMake } from "./make-flow.js";
import { approveNextAtPostingTime } from "./autopilot.js";
import { loadConnections } from "./connections.js";
import { createCrossPostsForDraft, markScheduledCrossPostsPosted } from "./crosspost.js";

// A posting time counts as due only inside this window after the slot:
// one check interval (so a tick landing just after the slot still
// catches it) plus 5 minutes of grace for a slow or restarted server.
// A server restarted hours after a slot must NOT approve a draft for
// that long-past slot — the window is what stops that.
export function postDueWindowMs(config) {
  return (config.schedulerIntervalMs ?? 60000) + 5 * 60 * 1000;
}

// Local "YYYY-MM-DD" — posting times and the pick time are local times,
// so "today" is local too (matching nextPostingTime in autopilot.js).
export function dayKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function minutesOf(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

// Make sure state.scheduler exists (old state files predate it) and
// return it. Mutates state so the bookkeeping persists on save.
export function ensureScheduler(state) {
  if (!state.scheduler || typeof state.scheduler !== "object") {
    state.scheduler = { lastPickDate: null, handledPosts: {} };
  }
  if (!state.scheduler.handledPosts || typeof state.scheduler.handledPosts !== "object") {
    state.scheduler.handledPosts = {};
  }
  return state.scheduler;
}

// True when today's daily pick time has passed AND no pick has run
// today at/after that time. state.lastRunAt is the source of truth;
// state.scheduler.lastPickDate is a belt-and-braces record of the same
// fact, set by the tick when it runs a pick. A run earlier today but
// before the pick time (e.g. a manual run at 05:30) does not count —
// the daily pick is still due at 06:00.
export function isPickDue(state, config, now = new Date()) {
  const pickMinutes = minutesOf(config.dailyPickTime ?? "06:00");
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  if (nowMinutes < pickMinutes) return false;
  const today = dayKey(now);
  const sched = state.scheduler;
  if (sched?.lastPickDate === today) return false;
  if (state.lastRunAt) {
    const last = new Date(state.lastRunAt);
    if (dayKey(last) === today && last.getHours() * 60 + last.getMinutes() >= pickMinutes) {
      return false;
    }
  }
  return true;
}

// Posting slots due right now: configured times today, inside the due
// window after the slot, not already handled. Pure — it marks nothing;
// the tick marks each slot handled as it deals with it, so a slot is
// never handled twice even if the tick runs again inside the window.
export function duePostingTimes(state, config, now = new Date()) {
  const sched = state.scheduler;
  const handled = sched?.handledPosts ?? {};
  const today = dayKey(now);
  const windowMs = postDueWindowMs(config);
  const due = [];
  for (const t of [...(config.postingTimes ?? [])].sort()) {
    const [h, m] = t.split(":").map(Number);
    const slot = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m, 0, 0);
    const slotKey = `${today}T${t}`;
    if (handled[slotKey]) continue;
    const ageMs = now.getTime() - slot.getTime();
    if (ageMs >= 0 && ageMs < windowMs) due.push({ time: t, slotKey });
  }
  return due;
}

// One scheduler tick. hooks: { make, approveNext } — injected so tests
// can use fakes; the server passes the real runMake and
// approveNextAtPostingTime. If the pick is due, run it; for each due
// posting slot, mark it handled and, if autopilot is on, approve the
// next waiting draft. Returns a summary; the caller owns saving state.
export async function runSchedulerTick(state, config, now = new Date(), hooks = {}) {
  const make = hooks.make ?? runMake;
  const approveNext = hooks.approveNext ?? approveNextAtPostingTime;
  // Connections are loaded once per tick (hooks.connections lets tests
  // inject a list); pausing a connection pauses autopilot and
  // cross-posts for that platform.
  const connections = hooks.connections ?? loadConnections();
  const sched = ensureScheduler(state);
  const summary = { picked: false, newDrafts: 0, approvals: [], dueSlots: [] };

  // Drop handled-post records from earlier days so the map stays small.
  const today = dayKey(now);
  for (const key of Object.keys(sched.handledPosts)) {
    if (!key.startsWith(today)) delete sched.handledPosts[key];
  }

  if (isPickDue(state, config, now)) {
    const result = await make(state, config);
    sched.lastPickDate = today;
    summary.picked = true;
    summary.newDrafts = result?.newDrafts?.length ?? 0;
  }

  for (const { time, slotKey } of duePostingTimes(state, config, now)) {
    sched.handledPosts[slotKey] = true;
    summary.dueSlots.push(time);
    // First, the drafts scheduled for THIS slot go (simulated-)live:
    // their cross-post records move from "scheduled" to
    // "simulated-posted".
    const markedPosted = markScheduledCrossPostsPosted(state, time);
    if (!state.autopilot) {
      summary.approvals.push({ time, ok: false, reason: "Autopilot is off.", postedNow: markedPosted.map((r) => r.id) });
      continue;
    }
    const res = approveNext(state, config.postingTimes, now, connections);
    if (res.ok) {
      // The newly approved draft gets its cross-post records now,
      // scheduled for its posting time (skipping paused platforms).
      createCrossPostsForDraft(state, res.draft, { scheduledFor: res.scheduledFor, connections });
    }
    summary.approvals.push({
      time,
      ok: res.ok,
      draftId: res.draft?.id,
      scheduledFor: res.scheduledFor,
      reason: res.ok ? undefined : res.reason,
      postedNow: markedPosted.map((r) => r.id),
    });
  }
  return summary;
}

// Legacy picks predate the multi-source collectors: every stored
// pick is either sourceless or "fixture" (the only source the old
// single-collector runs had). Those picks are stale — the user's
// machine showed only the original 6 fixture picks while the
// collectors now merge 19 across four sources. A stored pick with
// any other source proves the multi run already happened.
export function picksNeedRefresh(state, config) {
  if (config?.collector !== "multi") return false;
  const picks = state?.picks ?? [];
  if (!picks.length) return false;
  return !picks.some((p) => p.source && p.source !== "fixture");
}

// Boot-time migration for legacy picks: when the stored picks
// predate multi-source, run the make flow once so the new sources
// appear without waiting for tomorrow 06:00 or a manual run.
// Never re-runs once a multi-source pick exists, and never runs
// for an empty state (maybeFirstBootMake owns that case) or a
// non-multi collector. makeFn is injectable for tests; the server
// passes the real runMake.
export async function maybeRefreshLegacyPicks(state, config, makeFn = runMake) {
  if (!picksNeedRefresh(state, config)) return { ran: false, newDrafts: 0 };
  const result = await makeFn(state, config);
  return { ran: true, newDrafts: result?.newDrafts?.length ?? 0 };
}

// First boot: with no picks and no drafts at all, run the make flow
// once so the UI is useful immediately. With any existing state, do
// nothing — the daily tick handles later runs. makeFn is injectable
// for tests; the server passes the real runMake.
export async function maybeFirstBootMake(state, config, makeFn = runMake) {
  const hasHistory = (state.picks?.length ?? 0) > 0 || (state.drafts?.length ?? 0) > 0;
  if (hasHistory) return { ran: false, newDrafts: 0 };
  const result = await makeFn(state, config);
  return { ran: true, newDrafts: result?.newDrafts?.length ?? 0 };
}
