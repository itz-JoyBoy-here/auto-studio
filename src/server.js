// HTTP + API only. No scoring, no collecting, no autopilot logic here —
// those live in their own modules. The server just wires them together.
// Zero dependencies: Node's built-in http server, static files from public/.
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "./config.js";
import { loadState, saveState } from "./store.js";
import { withStateLock } from "./state-lock.js";
import { loadBrains, saveBrains, applyOutcomeToBrains } from "./brain.js";
import { runDailyPick } from "./picks.js";
import { runMake } from "./make-flow.js";
import { repairStaleDrafts, regenerateDraft, repairPageHygiene } from "./draft-repair.js";
import { runSchedulerTick, maybeFirstBootMake, maybeRefreshLegacyPicks } from "./scheduler.js";
import { renderDraft, rendersDir } from "./render.js";
import { validateCaptionStyle, captionStyleList } from "./caption-styles.js";
import {
  recordDecision,
  toggleAutopilot,
  canUnlockAutopilot,
  applyDraftDecision,
  approveNextAtPostingTime,
  nextPostingTime,
} from "./autopilot.js";
import { qualityReview, suggestCaptionStyle } from "./muse-ai.js";
import { getProviderStatus } from "./ai-provider.js";
import { hasPosted, historyFor, addHistory } from "./lifecycle.js";
import {
  loadConnections,
  saveConnections,
  addConnection,
  pauseConnection,
  resumeConnection,
  disconnectConnection,
} from "./connections.js";
import { createCrossPostsForDraft, updateYouTubeSettings } from "./crosspost.js";
import { permissionsSummary } from "./permissions.js";
import { buildDashboard } from "./dashboard.js";
import { nichesSummary } from "./niches.js";
import { requestDeletion, checkDeletion, confirmDeletion } from "./data-deletion.js";

const root = dirname(fileURLToPath(import.meta.url));
const publicDir = join(root, "..", "public");
const mime = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json" };

function send(res, status, body, type = "application/json") {
  res.writeHead(status, { "content-type": type });
  if (Buffer.isBuffer(body)) return res.end(body);
  res.end(typeof body === "string" ? body : JSON.stringify(body));
}

// Small JSON body reader for the POST routes that take a body
// (connections, data-deletion confirm). Returns the parsed object,
// {} for an empty body, or null for invalid JSON.
function readJsonBody(req) {
  return new Promise((resolve) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) req.destroy();
    });
    req.on("end", () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        resolve(null);
      }
    });
    req.on("error", () => resolve(null));
  });
}

// Learning at decision time: after a decision lands in a draft's
// history, record it into the page brains IMMEDIATELY — the hook that
// worked, the topic that didn't — instead of waiting for the next
// make run. Idempotent: applyOutcomeToBrains skips any draft already
// in brains.learnedDraftIds, so a reject of an already-learned draft
// never double-counts. Only called after a successful decision (the
// routes below return 400/404 before reaching it), never on a failed
// one. Persists via saveBrains only when something new was learned.
function learnFromDecisions(state) {
  const brains = loadBrains();
  const result = applyOutcomeToBrains(state, brains);
  if (result.learned.length > 0) saveBrains(brains);
  return result;
}

// Draft ids with a render currently running in the background —
// never two renders of the same draft at once.
const rendering = new Set();

const server = createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${config.port}`);
  // Every POST/PATCH here writes state, brains or connections, so each
  // one runs its load→mutate→save through the state lock (see
  // src/state-lock.js): without it, a scheduler tick overlapping an
  // approve POST worked from the same stale snapshot and the tick's
  // unconditional save overwrote the streak increment. GET routes stay
  // unlocked — read-only, they load a fresh snapshot and never save.
  if (req.method === "POST" || req.method === "PATCH") {
    return withStateLock(() => handleRequest(req, res, url));
  }
  return handleRequest(req, res, url);
});

// The request handler. Runs inside the state lock for mutating
// requests (see above) and unlocked for GETs.
async function handleRequest(req, res, url) {
  const state = loadState();

  // --- API ---
  if (url.pathname === "/api/status") {
    return send(res, 200, {
      approvalsInRow: state.approvalsInRow,
      autopilotUnlockStreak: config.autopilotUnlockStreak,
      autopilotUnlocked: canUnlockAutopilot(state, config.autopilotUnlockStreak),
      autopilot: state.autopilot,
      postingTimes: config.postingTimes,
      nextPostingTime: nextPostingTime(new Date(), config.postingTimes),
      lastRunAt: state.lastRunAt,
    });
  }
  if (url.pathname === "/api/ai/status" && req.method === "GET") {
    return send(res, 200, {
      ...getProviderStatus(),
      livePaths: ["platformCopyLive", "dashboardInsightsLive", "qualityReviewLive"],
      note: "No live Muse API is connected unless MODEL_API_KEY is set; without it the in-app Muse logic is used and every result is labelled muse-in-app.",
    });
  }
  if (url.pathname === "/api/brains" && req.method === "GET") {
    return send(res, 200, loadBrains());
  }
  // --- Niches (see src/niches.js) — every niche with its source
  // pages, destination channels and live counts, so the UI can show
  // which niche a reel belongs to and where it will go.
  if (url.pathname === "/api/niches" && req.method === "GET") {
    return send(res, 200, {
      niches: nichesSummary(state),
      note: "One page = one niche; one niche = one Instagram account + one YouTube channel. A reel goes to its niche's channels, never to another niche's. Channel names are example names until real accounts are connected.",
    });
  }
  if (url.pathname === "/api/picks" && req.method === "GET") {
    return send(res, 200, { picks: state.picks, example: true });
  }
  if (url.pathname === "/api/picks/run" && req.method === "POST") {
    const result = await runDailyPick(state, config);
    saveState(state);
    return send(res, 200, result);
  }
  if (url.pathname === "/api/drafts" && req.method === "GET") {
    // Each draft carries its Muse quality verdict (computed live, so
    // it never goes stale) and its Muse caption-style suggestion
    // alongside its lifecycle history.
    return send(res, 200, {
      drafts: state.drafts.map((d) => ({ ...d, quality: qualityReview(d), captionSuggestion: suggestCaptionStyle(d) })),
    });
  }
  // Lifecycle history for one draft — the audit trail (created,
  // approved, posted, rejected, failed, rendered, autopilot-approved,
  // cross-posted) that stops double-posting.
  const historyMatch = url.pathname.match(/^\/api\/drafts\/(.+)\/history$/);
  if (historyMatch && req.method === "GET") {
    const draft = state.drafts.find((d) => d.id === decodeURIComponent(historyMatch[1]));
    if (!draft) return send(res, 404, { error: "Draft not found" });
    return send(res, 200, { draftId: draft.id, history: historyFor(draft), posted: hasPosted(draft) });
  }
  // Regenerate one draft's script + caption plan from its own pick
  // data — the fix for drafts made by an older make run, which have
  // neither and fail the quality review forever. Any status: this
  // rebuilds content, it does not approve or post anything. The
  // startup migration below does the same for every stale draft on
  // boot, so this endpoint is the per-draft "try again" button.
  const regenMatch = url.pathname.match(/^\/api\/drafts\/(.+)\/regenerate$/);
  if (regenMatch && req.method === "POST") {
    const draft = state.drafts.find((d) => d.id === decodeURIComponent(regenMatch[1]));
    if (!draft) return send(res, 404, { error: "Draft not found" });
    const result = regenerateDraft(draft, loadBrains(), new Map(state.picks.map((p) => [p.id, p])));
    saveState(state);
    console.log(
      `regenerated draft ${draft.id}: script + ${result.captionLines} caption lines` +
        (result.missing.length ? ` (was missing: ${result.missing.join(", ")})` : ""),
    );
    return send(res, 200, { draft, ...result });
  }
  // Three distinct outcomes (Katran: post it now, approve it for your
  // posting time, or reject it). Existing approve/reject routes keep
  // working exactly as before; post-now is the new one. Approve and
  // post-now both count as approvals for the streak.
  //
  // Quality gate: approve and post-now are BLOCKED when the draft
  // fails the Muse quality review (400 + the reasons) — no `force`
  // override; reject is always allowed. Double-post guard: a draft
  // whose status is not "waiting", or whose lifecycle history already
  // shows a post, is rejected (400).
  const draftMatch = url.pathname.match(/^\/api\/drafts\/(.+)\/(approve|post-now|reject)$/);
  if (draftMatch && req.method === "POST") {
    const [, id, action] = draftMatch;
    const draft = state.drafts.find((d) => d.id === decodeURIComponent(id));
    if (!draft) return send(res, 404, { error: "Draft not found" });
    if (draft.status !== "waiting") return send(res, 400, { error: `Draft already ${draft.status}` });
    if (hasPosted(draft)) {
      return send(res, 400, { error: "Draft already posted — its lifecycle history shows a post; posting twice is not allowed." });
    }
    if (action !== "reject") {
      const quality = qualityReview(draft);
      if (quality.blocked) {
        return send(res, 400, { error: "Draft fails the Muse quality review — posting is blocked.", quality });
      }
    }
    applyDraftDecision(draft, action, config.postingTimes);
    // Cross-posting: an approved or posted draft gets one record per
    // platform (Instagram Reels + YouTube Shorts), scheduled or
    // simulated-posted; paused platforms are skipped, visibly.
    let crossPosts = [];
    if (action === "approve" || action === "post-now") {
      const connections = loadConnections();
      crossPosts = createCrossPostsForDraft(state, draft, {
        scheduledFor: action === "approve" ? draft.scheduledFor : null,
        connections,
      });
    }
    recordDecision(state, action !== "reject");
    saveState(state);
    // Learn immediately at decision time (see learnFromDecisions):
    // the next GET /api/brains already shows the note.
    const learned = learnFromDecisions(state);
    return send(res, 200, { draft, approvalsInRow: state.approvalsInRow, crossPosts, learned: learned.learned });
  }
  // Caption styles (Neon-inspired, see docs/NEON_EVIDENCE.md):
  // the named presets the preview editor offers. The full resolved
  // style lives on each draft as captionStyle.
  if (url.pathname === "/api/caption-styles" && req.method === "GET") {
    return send(res, 200, { styles: captionStyleList() });
  }

  // Change a draft's caption style. The stored render (if any) was
  // burned with the old style, so it is cleared — the card shows no
  // video until the draft is re-rendered with the new style. The
  // old files stay on disk but are no longer the draft's render.
  const styleMatch = url.pathname.match(/^\/api\/drafts\/(.+)\/caption-style$/);
  if (styleMatch && req.method === "PATCH") {
    const draft = state.drafts.find((d) => d.id === decodeURIComponent(styleMatch[1]));
    if (!draft) return send(res, 404, { error: "Draft not found" });
    if (rendering.has(draft.id)) {
      return send(res, 409, { error: "Render in progress for this draft — change the style after it finishes" });
    }
    const body = await readJsonBody(req);
    if (!body) return send(res, 400, { error: "Invalid JSON body." });
    const style = validateCaptionStyle(body);
    draft.captionStyle = style;
    draft.renderStatus = null;
    delete draft.renderMp4;
    delete draft.renderSrt;
    delete draft.renderAss;
    delete draft.renderVoiceover;
    delete draft.renderNarration;
    delete draft.renderedAt;
    delete draft.renderError;
    addHistory(draft, "caption-style", `Caption style set to ${style.styleId} (re-render to preview it).`);
    saveState(state);
    return send(res, 200, { ok: true, draftId: draft.id, captionStyle: style });
  }

  // Render a draft's captions into a real 1080x1920 MP4. Honest limit:
  // the background is a generated demo gradient, not real footage
  // (see src/render.js). Non-blocking: the request returns 202 at once
  // and ffmpeg runs in the background — the server stays responsive
  // while a render runs. The draft carries renderStatus ("rendering" /
  // "done" / "failed", plus renderMp4/renderSrt/renderedAt on success
  // or renderError on failure), visible via GET /api/drafts. Never
  // two renders of the same draft at once (in-memory guard below).
  const renderMatch = url.pathname.match(/^\/api\/drafts\/(.+)\/render$/);
  if (renderMatch && req.method === "POST") {
    const draft = state.drafts.find((d) => d.id === decodeURIComponent(renderMatch[1]));
    if (!draft) return send(res, 404, { error: "Draft not found" });
    const draftId = draft.id;
    if (rendering.has(draftId)) {
      return send(res, 409, { status: "rendering", draftId, error: "Render already in progress for this draft" });
    }
    rendering.add(draftId);
    draft.renderStatus = "rendering";
    delete draft.renderError;
    saveState(state);
    // Render completion also writes state, so it goes through the
    // same lock as the routes — a render finishing mid-approve must
    // not save a stale snapshot over the approval.
    renderDraft(draft)
      .then((result) =>
        withStateLock(() => {
          const s = loadState();
          const d = s.drafts.find((x) => x.id === draftId);
          if (d) {
            d.renderStatus = "done";
            d.renderMp4 = result.mp4;
            d.renderSrt = result.srt;
            d.renderAss = result.ass;
            d.renderVoiceover = result.voiceover;
            d.renderNarration = result.narration;
            d.renderedAt = new Date().toISOString();
            delete d.renderError;
            addHistory(d, "rendered", `Rendered to ${result.mp4} (1080x1920, ${result.durationS}s, style: ${result.styleId}, AI voiceover, generated background).`);
            saveState(s);
          }
          console.log(`render done: ${draftId} → ${result.mp4}`);
        }),
      )
      .catch((err) =>
        withStateLock(() => {
          const s = loadState();
          const d = s.drafts.find((x) => x.id === draftId);
          if (d) {
            d.renderStatus = "failed";
            d.renderError = err.message;
            addHistory(d, "failed", `Render failed: ${err.message}`);
            saveState(s);
          }
          console.error(`render failed: ${draftId}: ${err.message}`);
        }),
      )
      .finally(() => rendering.delete(draftId));
    return send(res, 202, {
      status: "rendering",
      draftId,
      demoBackground: true,
      note: "Render started in the background — AI voiceover first, then the video. Check GET /api/drafts for renderStatus. Generated background — replace with real footage before publishing.",
    });
  }
  if (url.pathname === "/api/autopilot/toggle" && req.method === "POST") {
    const result = toggleAutopilot(state, config.autopilotUnlockStreak);
    if (!result.ok) return send(res, 403, result);
    saveState(state);
    return send(res, 200, result);
  }
  // Explicit autopilot step (also what the scheduler does at posting
  // times): when autopilot is ON, approve the next waiting draft for
  // the next posting time. Respects the quality gate and paused
  // connections (see src/autopilot.js); the approved draft gets its
  // cross-post records, scheduled for its posting time.
  if (url.pathname === "/api/autopilot/approve-next" && req.method === "POST") {
    const connections = loadConnections();
    const result = approveNextAtPostingTime(state, config.postingTimes, new Date(), connections);
    if (!result.ok) return send(res, 400, result);
    const crossPosts = createCrossPostsForDraft(state, result.draft, {
      scheduledFor: result.scheduledFor,
      connections,
    });
    saveState(state);
    // Learn immediately at decision time, same as the manual routes.
    const learned = learnFromDecisions(state);
    return send(res, 200, { ...result, approvalsInRow: state.approvalsInRow, crossPosts, learned: learned.learned });
  }

  // --- Connections (Katran: "Open Connections, press Continue with
  // Facebook, and select the Page and the Instagram account when
  // Facebook asks.") — SIMULATED here: no real OAuth exists, so the
  // token stored is a labelled simulated token, never a real one.
  // Disconnect deletes the token immediately (Katran: "One button
  // removes the connection and deletes your access token.").
  if (url.pathname === "/api/connections" && req.method === "GET") {
    return send(res, 200, {
      connections: loadConnections(),
      simulated: true,
      note: "Simulated connections — no real OAuth exists in this project; tokens are simulated, never real credentials.",
    });
  }
  if (url.pathname === "/api/connections" && req.method === "POST") {
    const body = await readJsonBody(req);
    if (!body) return send(res, 400, { error: "Invalid JSON body." });
    const list = loadConnections();
    const result = addConnection(list, body);
    if (!result.ok) return send(res, 400, result);
    saveConnections(result.list);
    return send(res, 201, { connection: result.connection, simulated: true });
  }
  const connMatch = url.pathname.match(/^\/api\/connections\/(.+)\/(pause|resume|disconnect)$/);
  if (connMatch && req.method === "POST") {
    const [, id, action] = connMatch;
    const list = loadConnections();
    const fn = { pause: pauseConnection, resume: resumeConnection, disconnect: disconnectConnection }[action];
    const result = fn(list, decodeURIComponent(id));
    if (!result.ok) {
      return send(res, result.error === "Connection not found." ? 404 : 400, result);
    }
    saveConnections(list);
    return send(res, 200, result);
  }

  // --- Permissions (least-access scopes, src/permissions.js) ---
  if (url.pathname === "/api/permissions" && req.method === "GET") {
    return send(res, 200, permissionsSummary(loadConnections()));
  }

  // --- Posted page (Katran: "Each reel goes to Instagram and YouTube
  // Shorts together." / "Both show on your Posted page with a link.")
  // Simulated cross-post records — nothing was really uploaded.
  if (url.pathname === "/api/posted" && req.method === "GET") {
    return send(res, 200, {
      posted: state.posted ?? [],
      simulated: true,
      note: "Simulated cross-posts — nothing was really uploaded; no real posting integration exists.",
    });
  }
  // YouTube Shorts upload settings for one cross-post record: title,
  // description, visibility (unlisted | public | private, default
  // unlisted) and audience (madeForKids). Editable ONLY while the
  // record is "scheduled" — once simulated-posted the settings are
  // locked (400). The upload itself stays simulated.
  const ytSettingsMatch = url.pathname.match(/^\/api\/posted\/(.+)\/youtube-settings$/);
  if (ytSettingsMatch && (req.method === "PATCH" || req.method === "POST")) {
    const body = await readJsonBody(req);
    if (!body) return send(res, 400, { error: "Invalid JSON body." });
    const record = (state.posted ?? []).find((r) => r.id === decodeURIComponent(ytSettingsMatch[1]));
    if (!record) return send(res, 404, { error: "Cross-post record not found." });
    const result = updateYouTubeSettings(record, body);
    if (!result.ok) return send(res, 400, result);
    saveState(state);
    return send(res, 200, { record: result.record, simulated: true });
  }

  // --- Dashboard (REEL-INSPIRED, not a Katran website fact — see
  // src/dashboard.js). Real counts from state; per-reel views are
  // example / fixture views, never real analytics.
  if (url.pathname === "/api/dashboard" && req.method === "GET") {
    return send(res, 200, buildDashboard(state, config));
  }

  // --- Data deletion (Katran privacy policy + data-deletion page).
  // Request → confirmation code (30-day expiry); check by code;
  // confirm deletes the stored data (state, brains, connections,
  // renders) and keeps the completed request as the record. The email
  // route is a documented process only — this project has no mailbox.
  if (url.pathname === "/api/data-deletion/request" && req.method === "POST") {
    const request = requestDeletion();
    return send(res, 201, {
      ...request,
      note: "Keep this confirmation code — check the request status with it; confirming deletes your stored data.",
    });
  }
  if (url.pathname === "/api/data-deletion/check" && req.method === "GET") {
    const code = url.searchParams.get("code");
    if (!code) return send(res, 400, { error: "Missing ?code=… query parameter." });
    return send(res, 200, checkDeletion(code));
  }
  if (url.pathname === "/api/data-deletion/confirm" && req.method === "POST") {
    const body = await readJsonBody(req);
    if (!body || !body.code) return send(res, 400, { error: "Missing code in JSON body." });
    const result = confirmDeletion(body.code);
    if (!result.ok) return send(res, 400, result);
    return send(res, 200, {
      ...result,
      note: "Stored data deleted: state, brains, connections and renders. The completed request record is kept as the record of the deletion.",
    });
  }

  // --- Rendered videos ---
  // A finished render's file is linked from its draft card, so the
  // user can open the video straight from the app instead of copying
  // a path into a player. Only .mp4/.srt/.ass/.mp3 files directly
  // inside data/renders are served; the name is allow-listed so a
  // crafted path (../, absolute, other extensions) can never escape
  // that directory. Renders are the user's own draft output, and the
  // app only ever runs on localhost.
  const renderFileMatch = url.pathname.match(/^\/renders\/([^/]+)$/);
  if (renderFileMatch && req.method === "GET") {
    const name = decodeURIComponent(renderFileMatch[1]);
    if (!/^[A-Za-z0-9.@_:-]+\.(mp4|srt|ass|mp3)$/.test(name)) return send(res, 404, "Not found", "text/plain");
    const filePath = join(rendersDir, name);
    if (!filePath.startsWith(rendersDir) || !existsSync(filePath)) return send(res, 404, "Not found", "text/plain");
    const type = name.endsWith(".mp4") ? "video/mp4" : name.endsWith(".mp3") ? "audio/mpeg" : "text/plain";
    return send(res, 200, readFileSync(filePath), type);
  }

  // --- Static files ---
  const file = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
  const path = join(publicDir, file);
  if (!existsSync(path) || !path.startsWith(publicDir)) return send(res, 404, "Not found", "text/plain");
  return send(res, 200, readFileSync(path), mime[extname(path)] || "text/plain");
}

server.listen(config.port, async () => {
  console.log(`picks-studio running at http://localhost:${config.port}`);
  // First boot with no state at all: run the make flow once so the UI
  // has drafts immediately. Existing state is left alone — the daily
  // tick below handles later runs. Through the state lock, like every
  // other mutation: the server is already listening while this runs,
  // so a manual run arriving mid-boot must not load the same pre-boot
  // snapshot and append the same drafts twice or overwrite the
  // boot's work.
  await withStateLock(async () => {
    const bootState = loadState();
    const bootBrains = loadBrains();
    const boot = await maybeFirstBootMake(bootState, config);
    // Page hygiene first: drafts/brains from older runs can carry a
    // blank page (or a phantom "" brain). Re-attribute them before
    // anything else reads the state, so the stale-draft repair and the
    // pick refresh below both see real pages. Idempotent.
    const hygiene = repairPageHygiene(bootState, bootBrains);
    if (hygiene.brainsChanged) saveBrains(bootBrains);
    // Legacy picks predate the multi-source collectors: a state whose
    // picks are all fixture/sourceless never refreshes on its own
    // (the daily pick only runs once a day). Re-run the make flow
    // once on boot so the new sources appear now. Idempotent: once a
    // multi-source pick exists, this never runs again.
    const refresh = await maybeRefreshLegacyPicks(bootState, config);
    // Startup migration: drafts from an older make run have no script
    // or caption plan and fail the Muse quality review forever — no
    // approve, no render, no way forward. Rebuild them from their own
    // pick data instead of leaving them permanently unpostable. The
    // make flow does the same repair on every run; this covers the
    // case where no make is due (e.g. the daily pick already ran).
    // Idempotent: good drafts are untouched.
    const repaired = repairStaleDrafts(bootState, bootBrains);
    if (boot.ran || hygiene.draftsRepaired.length || hygiene.phantomRemoved || refresh.ran || repaired.length) {
      saveState(bootState);
      if (boot.ran) console.log(`First boot — ran Muse make: ${boot.newDrafts} new drafts`);
      if (hygiene.draftsRepaired.length) {
        console.log(
          `Page repair — assigned a page to ${hygiene.draftsRepaired.length} page-less draft(s): ` +
            hygiene.draftsRepaired.map((r) => `${r.id} → ${r.page}`).join(", "),
        );
      }
      if (hygiene.phantomRemoved) {
        console.log(
          `Page repair — removed the phantom blank-page brain ` +
            `(${hygiene.notesMoved} note(s) moved to their real page, ${hygiene.notesDropped} dropped as duplicates/unattributable)`,
        );
      }
      if (refresh.ran) console.log(`Pick refresh — stored picks predate multi-source, re-ran collectors: ${refresh.newDrafts} new drafts`);
      if (repaired.length) {
        console.log(
          `Startup repair — regenerated script + caption plan for ${repaired.length} stale draft(s): ` +
            repaired.map((r) => `${r.id} (${r.captionLines} caption lines)`).join(", "),
        );
      }
    }
  });
  // In-process scheduler: one tick every schedulerIntervalMs (60s),
  // plus one tick shortly after startup so today's pick / posting
  // slots are not missed until the first interval fires. The tick
  // calls the shared runMake for the daily pick and the existing
  // approveNextAtPostingTime at posting times — no logic copied here.
  // Through the state lock (see above), and saving ONLY when the tick
  // actually changed something: an unchanged tick used to save its
  // stale snapshot unconditionally, overwriting a concurrent approve
  // POST's streak increment.
  const tick = () =>
    withStateLock(async () => {
      try {
        const tickState = loadState();
        const before = JSON.stringify(tickState);
        const summary = await runSchedulerTick(tickState, config, new Date(), {
          make: runMake,
          approveNext: approveNextAtPostingTime,
        });
        if (JSON.stringify(tickState) !== before) saveState(tickState);
        // Scheduler approvals are decisions too: learn them at once
        // rather than waiting for the next make run.
        learnFromDecisions(tickState);
        if (summary.picked || summary.dueSlots.length > 0) {
          console.log(
            `scheduler tick: picked=${summary.picked} newDrafts=${summary.newDrafts} ` +
              `slots=${summary.dueSlots.join(",") || "none"} approvals=${JSON.stringify(summary.approvals)}`,
          );
        }
      } catch (err) {
        console.error(`scheduler tick failed: ${err.message}`);
      }
    });
  setTimeout(tick, 1000);
  setInterval(tick, config.schedulerIntervalMs);
});
