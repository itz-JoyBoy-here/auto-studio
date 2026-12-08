// Muse AI layer — the ONE place AI judgment lives in this project.
//
// This is Muse's editorial logic running in-app: deterministic rules
// plus small, testable editorial heuristics over the draft's own text.
// The synchronous functions below (qualityReview, platformCopy,
// dashboardInsights) are pure (same input = same output) so the tests
// can pin them down, and they stay the default: every current caller
// (server, cross-posting, dashboard) keeps working unchanged.
//
// LIVE PATH (src/ai-provider.js): when MODEL_API_KEY is set, the async
// *Live variants (platformCopyLive, dashboardInsightsLive,
// qualityReviewLive) FIRST try the live Muse API (Meta Model API) and
// fall back to the deterministic in-app logic on any failure — missing
// key, timeout, bad reply. Every Live result records which path
// produced it in `source`: "muse-live" | "muse-in-app". With no key
// configured, the live path is never attempted and the result is
// always the in-app one. There is NO fake "AI API" — a live connection
// exists only when a real key is configured.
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

import { callMuse, withFallback, extractJson } from "./ai-provider.js";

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
// Muse's caption-style suggestion for a draft — deterministic,
// from the draft's niche (the page brain's tone, not a model call):
// Finance reads best plain and trustworthy (Clean), Tech suits the
// loud neon look (Neon), Fitness suits the word-by-word highlight
// (Karaoke). It is a suggestion only: the draft card shows it, the
// user picks any style, and the render uses what is stored.
export function suggestCaptionStyle(draft) {
  const niche = draft?.niche ?? "general";
  const byNiche = {
    finance: { styleId: "clean", reason: "Finance reads best plain and trustworthy." },
    tech: { styleId: "neon", reason: "Tech suits the loud neon look." },
    fitness: { styleId: "karaoke", reason: "Fitness suits the word-by-word highlight." },
    general: { styleId: "clean", reason: "Clean works for any topic." },
  };
  return byNiche[niche] ?? byNiche.general;
}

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

  // Originality (Katran evidence, homepage, fetched 2026-12-08):
  //   "It copies the topic and the shape, never the footage, and
  //   makes it in your style." / "Your footage stays original.
  //   Topics and shapes are borrowed; videos are made fresh."
  // The source reel is recorded as inspiration only
  // (draft.sourceId / pickId + sourceUrl when present,
  // inspirationOnly: true); the script is this project's own
  // generated text and footage is never copied. BLOCK only when the
  // script is empty (already blocked above) or is nothing but the
  // source title repeated — a script with no added beats is not
  // original work. Anything else passes with the inspiration
  // recorded.
  const norm = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const sourceId = draft?.sourceId ?? draft?.pickId ?? null;
  const sourceUrl = draft?.sourceUrl ?? null;
  const scriptIsTitleOnly = script.length > 0 && norm(script) === norm(draft?.title) && norm(draft?.title).length > 0;
  const originalityPass = script.length > 0 && !scriptIsTitleOnly;
  if (scriptIsTitleOnly) {
    checks.push({ id: "originality", pass: false, blocking: true, detail: "Script only repeats the source title — no added beats, no original content." });
    reasons.push("Script only repeats the source title — no original content.");
  } else if (!script) {
    checks.push({ id: "originality", pass: false, blocking: true, detail: "No script — nothing original to post." });
  } else {
    checks.push({
      id: "originality",
      pass: true,
      blocking: true,
      detail: `Original: source ${sourceId ?? "unknown"} is inspiration only (topic + shape borrowed, footage never copied); the script is this project's own text.`,
    });
  }
  const originality = {
    pass: originalityPass,
    blocking: true,
    sourceId,
    sourceUrl,
    inspirationOnly: true,
    detail:
      checks.find((c) => c.id === "originality")?.detail ?? "",
  };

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
    originality,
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
  // Posted means drafts with status "posted-now" — ONE definition,
  // the same count the dashboard count line shows (postedDrafts).
  // Cross-post records are NOT added here: a scheduled slot going
  // live used to make insights say "2 posted" while postedDrafts was
  // 0. Cross-post totals stay visible separately in the dashboard
  // payload (postedCrossPosts) and the UI. Callers that pass only
  // draftsByStatus (no postedDrafts field) fall back to it.
  const posted = dashboard?.postedDrafts ?? byStatus["posted-now"] ?? 0;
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

// --- Live paths (Meta Model API via src/ai-provider.js) ---
//
// Each *Live variant FIRST tries the live Muse API when configured and
// falls back to the deterministic in-app function above on any failure.
// The result always carries `source: "muse-live" | "muse-in-app"` so a
// caller (and the UI) can say honestly which path produced it. The
// synchronous functions above are NOT changed: they stay the default
// for every current caller, and the live path is opt-in.
//
// qualityReviewLive: the deterministic rules are the hard gate and
// always win — a live "pass" never overrides a deterministic "fail"
// (missing hook/script/captions, unverified claim). The live verdict
// only refines a draft the rules already pass.

const LIVE_SYSTEM = "You are Muse, the editorial AI for a short-form video studio. Reply with JSON only, no other text.";

function hashtagsFrom(parsed, draft) {
  if (Array.isArray(parsed.hashtags) && parsed.hashtags.length > 0 && parsed.hashtags.every((h) => typeof h === "string" && h.startsWith("#"))) {
    return parsed.hashtags;
  }
  return platformCopy(draft, "instagram").hashtags;
}

export async function platformCopyLive(draft, platform) {
  // Same guard as the sync function, before any live attempt.
  if (platform !== "instagram" && platform !== "youtube") {
    throw new Error(`Unknown platform for copy: ${platform}`);
  }
  const inApp = () => ({ ...platformCopy(draft, platform), source: "muse-in-app" });
  return withFallback(async () => {
    const shape =
      platform === "instagram"
        ? `{"title": "...", "caption": "...", "hashtags": ["#..."]}`
        : `{"title": "... (max 100 chars)", "description": "...", "hashtags": ["#...", "#Shorts"]}`;
    const text = await callMuse([
      { role: "system", content: LIVE_SYSTEM },
      {
        role: "user",
        content:
          `Write ${platform === "instagram" ? "an Instagram Reels caption" : "a YouTube Shorts title and description"} for this draft. ` +
          `Title: ${draft?.title ?? ""}. Hook: ${draft?.hook ?? ""}. Script: ${draft?.script ?? ""}. ` +
          `Page: ${draft?.page ?? ""}. Style tone: ${draft?.style?.tone ?? ""}. ` +
          `Do not invent claims, figures, or topics — use only the draft's own words. Reply as JSON: ${shape}`,
      },
    ]);
    const parsed = extractJson(text);
    const title = typeof parsed.title === "string" && parsed.title.trim() ? parsed.title.trim() : null;
    if (!title) throw new Error("Live copy returned no title.");
    const style = draft?.style?.tone ?? "";
    if (platform === "instagram") {
      if (typeof parsed.caption !== "string" || !parsed.caption.trim()) throw new Error("Live copy returned no caption.");
      return { platform, title, caption: parsed.caption.trim(), hashtags: hashtagsFrom(parsed, draft), style, source: "muse-live" };
    }
    if (typeof parsed.description !== "string" || !parsed.description.trim()) throw new Error("Live copy returned no description.");
    return {
      platform,
      title: title.length > 100 ? `${title.slice(0, 97)}…` : title,
      description: parsed.description.trim(),
      hashtags: hashtagsFrom(parsed, draft),
      style,
      source: "muse-live",
    };
  }, inApp);
}

export async function dashboardInsightsLive(dashboard) {
  const inApp = () => ({ insights: dashboardInsights(dashboard), source: "muse-in-app" });
  return withFallback(async () => {
    const text = await callMuse([
      { role: "system", content: "You are Muse, the editorial AI for a short-form video studio. Reply with one short plain-text note, no JSON, no markdown." },
      {
        role: "user",
        content:
          `Write a one-paragraph dashboard note from these real numbers only — do not invent figures. ` +
          `Picks today: ${dashboard?.picksToday ?? 0}. Drafts by status: ${JSON.stringify(dashboard?.draftsByStatus ?? {})}. ` +
          `Posted cross-posts: ${dashboard?.postedCrossPosts ?? 0}. Approval streak: ${dashboard?.approvalStreak ?? 0} ` +
          `of ${dashboard?.autopilotUnlockStreak ?? 10} toward the autopilot unlock. Autopilot: ${dashboard?.autopilot ? "on" : "off"}. ` +
          `Top per-reel scores: ${JSON.stringify((dashboard?.perReelViews ?? []).slice(0, 3))}.`,
      },
    ]);
    const note = text.trim();
    if (!note) throw new Error("Live insights returned empty text.");
    return { insights: note, source: "muse-live" };
  }, inApp);
}

export async function qualityReviewLive(draft) {
  const base = qualityReview(draft);
  const inApp = () => ({ ...base, source: "muse-in-app" });
  return withFallback(async () => {
    const text = await callMuse([
      { role: "system", content: LIVE_SYSTEM },
      {
        role: "user",
        content:
          `Review this short-form draft for posting. Hook: ${draft?.hook ?? ""}. Script: ${draft?.script ?? ""}. ` +
          `Title: ${draft?.title ?? ""}. Duration: ${draft?.durationS ?? "?"}s (target 45–60s, but a short source clip is a warning, not a block). ` +
          `Captions present: ${Array.isArray(draft?.captions?.lines) && draft.captions.lines.length > 0}. ` +
          `Reply as JSON: {"verdict": "pass" | "needs-work" | "fail", "reasons": ["..."], "warnings": ["..."]}. ` +
          `Fail only for a missing hook, a hook not in the script, a missing script, missing captions, or an unverified claim word (million, billion, guaranteed, risk-free).`,
      },
    ]);
    const parsed = extractJson(text);
    if (!["pass", "needs-work", "fail"].includes(parsed.verdict)) throw new Error("Live review returned an unknown verdict.");
    const reasons = Array.isArray(parsed.reasons) ? parsed.reasons.filter((r) => typeof r === "string") : base.reasons;
    const warnings = Array.isArray(parsed.warnings) ? parsed.warnings.filter((w) => typeof w === "string") : base.warnings;
    // Deterministic rules are the hard gate: a live "pass" never
    // overrides a deterministic "fail", and a live "fail" still blocks.
    const verdict = base.blocked ? "fail" : parsed.verdict;
    const blocked = base.blocked || parsed.verdict === "fail";
    return {
      ...base,
      verdict,
      blocked,
      reasons: base.blocked ? base.reasons : reasons,
      warnings: base.blocked ? base.warnings : warnings,
      verdictLine:
        verdict === "pass"
          ? "Pass — hook, script, captions and claims all check out."
          : verdict === "needs-work"
            ? `Needs work — postable, but: ${warnings.join(" ")}`
            : `Fail — not postable: ${(base.blocked ? base.reasons : reasons).join(" ")}`,
      source: "muse-live",
    };
  }, inApp);
}
