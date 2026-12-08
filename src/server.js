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
  // (see src/render.js). Takes seconds — the request waits for ffmpeg.
  const renderMatch = url.pathname.match(/^\/api\/drafts\/(.+)\/render$/);
  if (renderMatch && req.method === "POST") {
    const draft = state.drafts.find((d) => d.id === decodeURIComponent(renderMatch[1]));
    if (!draft) return send(res, 404, { error: "Draft not found" });
    try {
      const result = await renderDraft(draft);
      return send(res, 200, { ...result, demoBackground: true, note: "Demo background — replace with real footage before publishing." });
    } catch (err) {
      return send(res, 500, { error: err.message });
    }
  }
  if (url.pathname === "/api/autopilot/toggle" && req.method === "POST") {
    const result = toggleAutopilot(state, config.autopilotUnlockStreak);
    if (!result.ok) return send(res, 403, result);
    saveState(state);
    return send(res, 200, result);
  }
  // Explicit autopilot step (no scheduler yet): when autopilot is ON,
  // approve the next waiting draft for the next posting time.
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

server.listen(config.port, () => {
  console.log(`picks-studio running at http://localhost:${config.port}`);
});
