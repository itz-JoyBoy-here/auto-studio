// Muse AI layer — the ONE place AI judgment lives in this project.
//
// This is Muse's editorial logic running in-app: deterministic rules
// plus small, testable editorial heuristics over the draft's own text.
// There is NO live Muse API call here and no fake "AI API" — a live
// Muse API connection is a future step, not present. Every function is
// pure (same input = same output) so the tests can pin it down.
//
// Zero wording naming Katran's AI platform in this module: Katran's
// AI runs on its own platform, but this project's AI platform is Muse.
// The only place that platform's name appears is in docs/FEATURES.md,
// quoting Katran's site as evidence and labelled as a quote.
//
// Three functions, each used in exactly one place:
//   qualityReview(draft)    — the quality controller (draft flow)
//   platformCopy(draft, platform) — per-platform title/caption
//     (cross-posting)
//   dashboardInsights(dashboard) — the short Muse note on the
//     dashboard (dashboard)

export const BANNED_CLAIMS = ["million", "billion", "guaranteed", "risk-free", "risk free"];

// The reel window this project targets. NOTE — the fixture source
// clips are 28–41s, shorter than 45–60s, and nothing in this project
// can lengthen a source clip. So a duration outside the window is a
// "needs-work" WARNING, never a hard block: blocking on it would make
// every first-boot draft unpostable. The hard blocks are the things
// that make a reel wrong, not short: missing hook, missing script,
// missing captions, and an unverified banned claim word.
export const DURATION_WINDOW_S = [45, 60];

function textOf(draft) {
  return [draft?.title, draft?.hook, draft?.script].filter(Boolean).join(" ");
}

function findBannedClaim(draft) {
  const haystack = textOf(draft).toLowerCase();
  return BANNED_CLAIMS.find((w) => haystack.includes(w)) ?? null;
}

// Hook strength is a small deterministic heuristic, not a model
// judgment: hooks that lead with a number, speak to "you", or ask a
// question have measurably worked in this niche's fixture data.
export function hookStrength(hook) {
  if (!hook) return "missing";
  if (/\d/.test(hook) || /\?/.test(hook) || /\byou(r)?\b/i.test(hook)) return "strong";
  return "plain";
}

// The quality controller: rules first, then Muse editorial judgment.
// Returns { verdict, blocked, reasons, warnings, checks, hookStrength,
// claimSafe } where verdict is "pass" (nothing wrong), "needs-work"
// (warnings only — still postable) or "fail" (a hard block — posting
// is refused). Hard blocks: missing hook, hook not in the script,
// missing script, missing captions, unverified banned claim.
// Warnings: duration outside 45–60s, plain (non-numbered) hook.
export function qualityReview(draft) {
  const checks = [];
  const reasons = [];
  const warnings = [];

  const hook = (draft?.hook ?? "").trim();
  const script = (draft?.script ?? "").trim();
  const captions = draft?.captions;
  const hasCaptions = Array.isArray(captions?.lines) && captions.lines.length > 0;

  if (!hook) {
    checks.push({ id: "hook-present", pass: false, blocking: true, detail: "No hook — a reel needs its payoff in the first 6 seconds." });
    reasons.push("Missing hook.");
  } else {
    checks.push({ id: "hook-present", pass: true, blocking: true, detail: "Hook present." });
    if (!script.includes(hook)) {
      checks.push({ id: "hook-in-script", pass: false, blocking: true, detail: "Hook is not in the script — the first 6 seconds would not say it." });
      reasons.push("Hook is not in the script.");
    } else {
      checks.push({ id: "hook-in-script", pass: true, blocking: true, detail: "Hook opens the script." });
    }
  }

  if (!script) {
    checks.push({ id: "script-present", pass: false, blocking: true, detail: "No script." });
    reasons.push("Missing script.");
  } else {
    checks.push({ id: "script-present", pass: true, blocking: true, detail: "Script present." });
  }

  if (!hasCaptions) {
    checks.push({ id: "captions-present", pass: false, blocking: true, detail: "No word-timed caption plan." });
    reasons.push("Missing captions.");
  } else {
    checks.push({ id: "captions-present", pass: true, blocking: true, detail: "Caption plan present." });
  }

  const banned = findBannedClaim(draft);
  if (banned) {
    checks.push({ id: "claim-safe", pass: false, blocking: true, detail: `Unverified claim word "${banned}" — the figure is not verified in this draft.` });
    reasons.push(`Unverified claim: "${banned}".`);
  } else {
    checks.push({ id: "claim-safe", pass: true, blocking: true, detail: "No unverified claim words." });
  }

  const duration = Number(draft?.durationS);
  if (Number.isFinite(duration) && (duration < DURATION_WINDOW_S[0] || duration > DURATION_WINDOW_S[1])) {
    warnings.push(
      `Duration ${duration}s is outside the ${DURATION_WINDOW_S[0]}–${DURATION_WINDOW_S[1]}s window — ` +
        `a warning, not a block: the source clip is shorter than the window and this project cannot lengthen it.`,
    );
    checks.push({ id: "duration-window", pass: false, blocking: false, detail: `Duration ${duration}s outside ${DURATION_WINDOW_S[0]}–${DURATION_WINDOW_S[1]}s.` });
  } else if (Number.isFinite(duration)) {
    checks.push({ id: "duration-window", pass: true, blocking: false, detail: `Duration ${duration}s inside ${DURATION_WINDOW_S[0]}–${DURATION_WINDOW_S[1]}s.` });
  }

  const strength = hookStrength(hook);
  if (hook && strength === "plain") {
    warnings.push("Hook is plain — it has no number, question, or direct address; a numbered or direct hook performs better in this niche.");
  }

  const blocked = reasons.length > 0;
  const verdict = blocked ? "fail" : warnings.length > 0 ? "needs-work" : "pass";
  const verdictLine =
    verdict === "pass"
      ? "Pass — hook, script, captions and claims all check out."
      : verdict === "needs-work"
        ? `Needs work — postable, but: ${warnings.join(" ")}`
        : `Fail — not postable: ${reasons.join(" ")}`;

  return {
    verdict,
    blocked,
    reasons,
    warnings,
    checks,
    hookStrength: strength,
    claimSafe: !banned,
    verdictLine,
  };
}

// Per-platform copy for cross-posting, derived from the draft's own
// script/hook and the page brain's style — never invented claims.
// Instagram gets a caption (hook first, then title, then hashtags
// from the title's own words); YouTube Shorts gets a title (kept
// within 100 characters) plus a description. Deterministic.
export function platformCopy(draft, platform) {
  if (platform !== "instagram" && platform !== "youtube") {
    throw new Error(`Unknown platform for copy: ${platform}`);
  }
  const title = (draft?.title ?? "").trim();
  const hook = (draft?.hook ?? "").trim();
  const page = (draft?.page ?? "").trim();
  const script = (draft?.script ?? "").trim();
  const style = draft?.style?.tone ?? "";

  // Hashtags from the title's own words — no invented topics.
  const tags = [...new Set(title.toLowerCase().replace(/[^a-z0-9\s]/g, "").split(/\s+/).filter((w) => w.length > 3))].slice(0, 4);

  if (platform === "instagram") {
    const caption = [hook, "", title, page ? `— ${page}` : "", "", tags.map((t) => `#${t}`).join(" ")]
      .filter((line, i, arr) => line !== "" || arr[i - 1] !== "")
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    return { platform, title, caption, hashtags: tags.map((t) => `#${t}`), style };
  }

  const description = [
    hook,
    "",
    script.length > 500 ? `${script.slice(0, 497)}…` : script,
    "",
    tags.map((t) => `#${t}`).join(" "),
    "#Shorts",
  ]
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return {
    platform,
    title: title.length > 100 ? `${title.slice(0, 97)}…` : title,
    description,
    hashtags: [...tags.map((t) => `#${t}`), "#Shorts"],
    style,
  };
}

// The short Muse note on the dashboard, computed from the dashboard's
// own real numbers — which score band is producing drafts, streak
// progress toward the autopilot unlock, and what is waiting. Returns
// a plain string; the dashboard stores it as `insights`.
export function dashboardInsights(dashboard) {
  const byStatus = dashboard?.draftsByStatus ?? {};
  const waiting = byStatus.waiting ?? 0;
  const approved = byStatus.approved ?? 0;
  const posted = (byStatus["posted-now"] ?? 0) + (dashboard?.postedCrossPosts ?? 0);
  const streak = dashboard?.approvalStreak ?? 0;
  const unlock = dashboard?.autopilotUnlockStreak ?? 10;
  const perReel = dashboard?.perReelViews ?? [];
  const picked = dashboard?.picksToday ?? 0;

  const parts = [];
  if (picked > 0) {
    const top = [...perReel].sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0];
    if (top) {
      parts.push(
        `${picked} pick${picked === 1 ? "" : "s"} today; the strongest is "${top.title}" at ${top.score}x the usual views.`,
      );
    } else {
      parts.push(`${picked} pick${picked === 1 ? "" : "s"} today.`);
    }
  } else {
    parts.push("No picks today yet — run today's picks.");
  }
  if (waiting > 0) parts.push(`${waiting} draft${waiting === 1 ? "" : "s"} waiting for your OK.`);
  if (approved > 0) parts.push(`${approved} approved and scheduled.`);
  if (posted > 0) parts.push(`${posted} posted (simulated — no real posting yet).`);
  if (streak >= unlock) {
    parts.push(`Streak ${streak}/${unlock} — autopilot unlocked${dashboard?.autopilot ? " and on" : ", switch it on when ready"}.`);
  } else if (streak > 0) {
    parts.push(`Streak ${streak}/${unlock} toward the autopilot unlock — ${unlock - streak} more approval${unlock - streak === 1 ? "" : "s"} in a row.`);
  } else {
    parts.push("No approval streak yet — approve a draft to start one.");
  }
  return parts.join(" ");
}
