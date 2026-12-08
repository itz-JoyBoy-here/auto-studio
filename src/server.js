// HTTP + API only. No scoring, no collecting, no autopilot logic here —
// those live in their own modules. The server just wires them together.
// Zero dependencies: Node's built-in http server, static files from public/.
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "./config.js";
import { loadState, saveState } from "./store.js";
import { loadBrains } from "./brain.js";
import { runDailyPick } from "./picks.js";
import { runMake } from "./make-flow.js";
import { runSchedulerTick, maybeFirstBootMake } from "./scheduler.js";
import { renderDraft } from "./render.js";
import {
  recordDecision,
  toggleAutopilot,
  canUnlockAutopilot,
  applyDraftDecision,
  approveNextAtPostingTime,
  nextPostingTime,
} from "./autopilot.js";

const root = dirname(fileURLToPath(import.meta.url));
const publicDir = join(root, "..", "public");
const mime = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json" };

function send(res, status, body, type = "application/json") {
  res.writeHead(status, { "content-type": type });
  if (Buffer.isBuffer(body)) return res.end(body);
  res.end(typeof body === "string" ? body : JSON.stringify(body));
}

// Draft ids with a render currently running in the background —
// never two renders of the same draft at once.
const rendering = new Set();

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${config.port}`);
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
  if (url.pathname === "/api/brains" && req.method === "GET") {
    return send(res, 200, loadBrains());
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
    return send(res, 200, { drafts: state.drafts });
  }
  // Three distinct outcomes (Katran: post it now, approve it for your
  // posting time, or reject it). Existing approve/reject routes keep
  // working exactly as before; post-now is the new one. Approve and
  // post-now both count as approvals for the streak.
  const draftMatch = url.pathname.match(/^\/api\/drafts\/(.+)\/(approve|post-now|reject)$/);
  if (draftMatch && req.method === "POST") {
    const [, id, action] = draftMatch;
    const draft = state.drafts.find((d) => d.id === decodeURIComponent(id));
    if (!draft) return send(res, 404, { error: "Draft not found" });
    if (draft.status !== "waiting") return send(res, 400, { error: `Draft already ${draft.status}` });
    applyDraftDecision(draft, action, config.postingTimes);
    recordDecision(state, action !== "reject");
    saveState(state);
    return send(res, 200, { draft, approvalsInRow: state.approvalsInRow });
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
    renderDraft(draft)
      .then((result) => {
        const s = loadState();
        const d = s.drafts.find((x) => x.id === draftId);
        if (d) {
          d.renderStatus = "done";
          d.renderMp4 = result.mp4;
          d.renderSrt = result.srt;
          d.renderedAt = new Date().toISOString();
          delete d.renderError;
          saveState(s);
        }
        console.log(`render done: ${draftId} → ${result.mp4}`);
      })
      .catch((err) => {
        const s = loadState();
        const d = s.drafts.find((x) => x.id === draftId);
        if (d) {
          d.renderStatus = "failed";
          d.renderError = err.message;
          saveState(s);
        }
        console.error(`render failed: ${draftId}: ${err.message}`);
      })
      .finally(() => rendering.delete(draftId));
    return send(res, 202, {
      status: "rendering",
      draftId,
      demoBackground: true,
      note: "Render started in the background — check GET /api/drafts for renderStatus. Demo background — replace with real footage before publishing.",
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
  // the next posting time.
  if (url.pathname === "/api/autopilot/approve-next" && req.method === "POST") {
    const result = approveNextAtPostingTime(state, config.postingTimes);
    if (!result.ok) return send(res, 400, result);
    saveState(state);
    return send(res, 200, { ...result, approvalsInRow: state.approvalsInRow });
  }

  // --- Static files ---
  const file = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
  const path = join(publicDir, file);
  if (!existsSync(path) || !path.startsWith(publicDir)) return send(res, 404, "Not found", "text/plain");
  return send(res, 200, readFileSync(path), mime[extname(path)] || "text/plain");
});

server.listen(config.port, async () => {
  console.log(`picks-studio running at http://localhost:${config.port}`);
  // First boot with no state at all: run the make flow once so the UI
  // has drafts immediately. Existing state is left alone — the daily
  // tick below handles later runs.
  const bootState = loadState();
  const boot = await maybeFirstBootMake(bootState, config);
  if (boot.ran) {
    saveState(bootState);
    console.log(`First boot — ran Muse make: ${boot.newDrafts} new drafts`);
  }
  // In-process scheduler: one tick every schedulerIntervalMs (60s),
  // plus one tick shortly after startup so today's pick / posting
  // slots are not missed until the first interval fires. The tick
  // calls the shared runMake for the daily pick and the existing
  // approveNextAtPostingTime at posting times — no logic copied here.
  const tick = async () => {
    try {
      const tickState = loadState();
      const summary = await runSchedulerTick(tickState, config, new Date(), {
        make: runMake,
        approveNext: approveNextAtPostingTime,
      });
      saveState(tickState);
      if (summary.picked || summary.dueSlots.length > 0) {
        console.log(
          `scheduler tick: picked=${summary.picked} newDrafts=${summary.newDrafts} ` +
            `slots=${summary.dueSlots.join(",") || "none"} approvals=${JSON.stringify(summary.approvals)}`,
        );
      }
    } catch (err) {
      console.error(`scheduler tick failed: ${err.message}`);
    }
  };
  setTimeout(tick, 1000);
  setInterval(tick, config.schedulerIntervalMs);
});
