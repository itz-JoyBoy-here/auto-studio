// Autopilot gate — pure logic, no I/O.
// Rule (mirrors Katran): autopilot stays locked until 10 approvals in a
// row. One rejection resets the streak to 0. Even unlocked, autopilot is
// OFF until the user switches it on.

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
