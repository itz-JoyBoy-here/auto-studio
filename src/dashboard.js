// Dashboard — real counts from state, nothing invented.
//
// Katran evidence: the website does NOT describe a dashboard — this
// feature is REEL-INSPIRED, not a website fact. The creator's
// Instagram reel showed a dashboard with per-reel views and
// production counts; this module is our own read-only view over
// state, labelled as such. Never present it as a Katran website fact,
// and never present the views as real analytics.
//
// Every number comes from state (picks, drafts, posted records,
// streak, autopilot). Per-reel views come from the fixture seed data
// (state.picks carry the example views) and are labelled example /
// fixture views in the API response and the UI — they are NOT real
// analytics. The Muse insights note comes from src/muse-ai.js
// dashboardInsights, computed from these same numbers.

import { canUnlockAutopilot } from "./autopilot.js";
import { dashboardInsights } from "./muse-ai.js";
import { nichesSummary } from "./niches.js";

export function buildDashboard(state, config) {
  const drafts = state.drafts ?? [];
  const picks = state.picks ?? [];
  const posted = state.posted ?? [];

  const draftsByStatus = { waiting: 0, approved: 0, "posted-now": 0, rejected: 0 };
  for (const d of drafts) {
    if (d.status in draftsByStatus) draftsByStatus[d.status] += 1;
    else draftsByStatus[d.status] = (draftsByStatus[d.status] ?? 0) + 1;
  }

  const inProduction = drafts.filter((d) => d.renderStatus === "rendering").length;
  const scheduled = drafts.filter((d) => d.status === "approved").length;
  const postedCrossPosts = posted.filter((r) => r.status === "simulated-posted").length;
  const scheduledCrossPosts = posted.filter((r) => r.status === "scheduled").length;

  // Per-page counts (multi-page support): picks and drafts broken
  // down by page, so the Dashboard can show each page separately.
  // A page appears here once it has a pick or a draft. Picks/drafts
  // with no page are skipped — a blank page is bad data for the
  // hygiene repair (src/draft-repair.js) to fix, not a page called
  // "unknown" to show the user.
  const perPage = {};
  const pageEntry = (page) =>
    (perPage[page] ??= { page, picks: 0, picked: 0, drafts: 0, waiting: 0, approved: 0, posted: 0, rejected: 0 });
  for (const p of picks) {
    if (!p.page) continue;
    const entry = pageEntry(p.page);
    entry.picks += 1;
    if (p.status === "picked") entry.picked += 1;
  }
  for (const d of drafts) {
    if (!d.page) continue;
    const entry = pageEntry(d.page);
    entry.drafts += 1;
    if (d.status === "waiting") entry.waiting += 1;
    else if (d.status === "approved") entry.approved += 1;
    else if (d.status === "posted-now") entry.posted += 1;
    else if (d.status === "rejected") entry.rejected += 1;
  }

  const dashboard = {
    // Real counts from state.
    picksToday: picks.filter((p) => p.status === "picked").length,
    picksSkipped: picks.filter((p) => p.status === "skipped").length,
    draftsByStatus,
    draftsTotal: drafts.length,
    perPage,
    // Per-niche counts (see src/niches.js): the same picks and
    // drafts broken down by niche, so the Dashboard answers "which
    // niche is this reel for" at a glance.
    perNiche: nichesSummary(state),
    inProduction,
    scheduled,
    scheduledCrossPosts,
    postedDrafts: draftsByStatus["posted-now"],
    postedCrossPosts,
    approvalStreak: state.approvalsInRow ?? 0,
    autopilotUnlockStreak: config.autopilotUnlockStreak,
    autopilotUnlocked: canUnlockAutopilot(state, config.autopilotUnlockStreak),
    autopilot: state.autopilot ?? false,
    lastRunAt: state.lastRunAt ?? null,
    // Per-reel views from the fixture seed data — EXAMPLE views, not
    // real analytics. Labelled example in the API response and UI.
    perReelViews: picks.map((p) => ({
      pickId: p.id,
      title: p.title,
      page: p.page,
      views: p.views ?? null,
      score: p.score,
      status: p.status,
      example: true,
    })),
    example: true,
    note: "Counts are real (from this project's own state). Per-reel views are example / fixture views, not real analytics.",
  };

  dashboard.insights = dashboardInsights(dashboard);
  return dashboard;
}
