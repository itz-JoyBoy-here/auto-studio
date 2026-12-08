// Settings only. Nothing else in the app reads environment variables or
// hard-coded numbers — change behaviour here, in one place.
export const config = {
  // A reel is a "pick" when it got at least this many times its page's
  // usual views. Katran's examples pick 3.8x–5.2x and skip 1.1x.
  // The limit is PER NICHE per day (see src/niches.js): each niche is
  // one Katran-style page, so Finance, Tech and Fitness each get up
  // to this many picks a day instead of sharing one global limit.
  pickThreshold: 3.0,
  // How many picks become drafts per niche per daily run.
  picksPerDay: 3,
  // Posting times (24h). Used by the UI week view; nothing posts yet in v1.
  postingTimes: ["13:00", "19:30"],
  // Daily pick time (24h, local time) — Katran picks at 06:00. The
  // in-process scheduler runs the daily pick once a day at/after this.
  dailyPickTime: "06:00",
  // How often the in-process scheduler checks (server only, ms).
  schedulerIntervalMs: 60000,
  // Which collector to use. See src/collectors/index.js — register a new
  // one there and change this name, nothing else.
  // "multi" merges every collector in `collectors` below into one
  // daily run (src/collectors/multi.js). Backwards compatible: set
  // this to any single collector name (e.g. "fixture") and only that
  // source runs — the `collectors` list is ignored then.
  collector: "multi",
  // The sources the "multi" collector merges, in order. Every one is
  // an EXAMPLE collector (labelled example seed data, no live
  // fetching) — see src/collectors/index.js for what each source is.
  collectors: ["fixture", "youtube-example", "news-example", "reddit-example"],
  // How many approvals in a row unlock autopilot.
  autopilotUnlockStreak: 10,
  port: Number(process.env.PORT || 3000),
};
