// Settings only. Nothing else in the app reads environment variables or
// hard-coded numbers — change behaviour here, in one place.
export const config = {
  // A reel is a "pick" when it got at least this many times its page's
  // usual views. Katran's examples pick 3.8x–5.2x and skip 1.1x.
  pickThreshold: 3.0,
  // How many picks become drafts per daily run.
  picksPerDay: 3,
  // Posting times (24h). Used by the UI week view; nothing posts yet in v1.
  postingTimes: ["13:00", "19:30"],
  // Which collector to use. See src/collectors/index.js — register a new
  // one there and change this name, nothing else.
  collector: "fixture",
  // How many approvals in a row unlock autopilot.
  autopilotUnlockStreak: 10,
  port: Number(process.env.PORT || 3000),
};
