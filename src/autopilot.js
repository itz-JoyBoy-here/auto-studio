// Autopilot gate — pure logic, no I/O.
// Rule (mirrors Katran): autopilot stays locked until 10 approvals in a
// row. One rejection resets the streak to 0. Even unlocked, autopilot is
// OFF until the user switches it on.
//
// Approval outcomes (Katran: watch the reel, then post it now, approve
// it for your posting time, or reject it):
//   approve   — approved for the next posting time (scheduledFor set)
//   post-now  — approved to post now (no real posting exists in v1 —
//               this only marks the draft; nothing is uploaded)
//   reject    — rejected; resets the streak and switches autopilot off
// All three are approval-streak decisions: approve and post-now count
// as approvals, reject resets the streak.

export function canUnlockAutopilot(state, unlockStreak) {
  return state.approvalsInRow >= unlockStreak;
}

export function recordDecision(state, approved) {
  state.approvalsInRow = approved ? state.approvalsInRow + 1 : 0;
  if (!approved) state.autopilot = false; // a rejection switches it off
  return state.approvalsInRow;
}

export function toggleAutopilot(state, unlockStreak) {
  if (!state.autopilot && !canUnlockAutopilot(state, unlockStreak)) {
    return { ok: false, reason: `Locked — ${unlockStreak} approvals in a row needed.` };
  }
  state.autopilot = !state.autopilot;
  return { ok: true, autopilot: state.autopilot };
}

// Next posting slot ("HH:MM") after `now`, from the configured times.
// If every slot today has passed, it is tomorrow's first slot.
export function nextPostingTime(now, postingTimes) {
  const sorted = [...postingTimes].sort();
  const minutes = now.getHours() * 60 + now.getMinutes();
  for (const t of sorted) {
    const [h, m] = t.split(":").map(Number);
    if (h * 60 + m > minutes) return t;
  }
  return sorted[0];
}

// Apply one of the three draft decisions. Pure: mutates and returns
// the draft. The server and the tests both use this — the status
// strings are decided here, in one place.
export function applyDraftDecision(draft, action, postingTimes, now = new Date()) {
  if (action === "approve") {
    draft.status = "approved";
    draft.scheduledFor = nextPostingTime(now, postingTimes);
    draft.approvedBy = "you";
  } else if (action === "post-now") {
    draft.status = "posted-now";
    draft.scheduledFor = null;
    draft.approvedBy = "you";
  } else if (action === "reject") {
    draft.status = "rejected";
    draft.scheduledFor = null;
  } else {
    throw new Error(`Unknown draft decision: ${action}`);
  }
  return draft;
}

// Autopilot approval at posting time. There is no scheduler in this
// project yet, so this is an explicit step, not a background job: the
// make command (and the API) call it when a posting time comes round.
// When autopilot is ON it approves the oldest waiting draft for the
// next posting time and records the approval; otherwise it says why
// nothing happened.
export function approveNextAtPostingTime(state, postingTimes, now = new Date()) {
  if (!state.autopilot) return { ok: false, reason: "Autopilot is off." };
  const draft = state.drafts.find((d) => d.status === "waiting");
  if (!draft) return { ok: false, reason: "No waiting drafts." };
  applyDraftDecision(draft, "approve", postingTimes, now);
  draft.approvedBy = "autopilot";
  recordDecision(state, true);
  return { ok: true, draft, scheduledFor: draft.scheduledFor };
}
