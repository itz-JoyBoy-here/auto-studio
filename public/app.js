// UI talks to the server only through /api/* — it knows nothing about
// scoring, collectors or storage. That is what keeps it loosely coupled.
//
// Multi-view app: one <section data-view> per view, only one visible at a
// time. Nav clicks switch views client-side (no reload) and load that
// view's data; #hash deep-links (e.g. #drafts) work on load and via
// back/forward. refresh() still reloads everything, for after an action.
const $ = (id) => document.getElementById(id);
const VIEWS = ["dashboard", "niches", "picks", "drafts", "posted", "brains", "connections", "permissions"];
let currentView = "dashboard";
let picksPageFilter = "all";
let picksNicheFilter = "all";
let draftsPageFilter = "all";
let draftsNicheFilter = "all";
let draftsPollTimer = null;

async function api(path, method = "GET", body) {
  const res = await fetch(path, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  // A non-JSON body (e.g. a proxy error page) used to throw inside
  // res.json() and fail the whole click silently. Return a plain
  // error object instead, so every caller can show it.
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (data && typeof data === "object") return data;
  return { error: `Server returned HTTP ${res.status} with no JSON body.` };
}

// Per-draft feedback, shown inline in the draft card (never an
// alert, never silent): the outcome of the last action on that
// draft — a confirmation, the exact quality reasons on a block, or
// a "couldn't reach the server" on a network failure. It lives
// outside the server data, so refresh() re-renders it into the card
// instead of wiping it.
let draftFeedback = {};

function setDraftFeedback(id, kind, text) {
  draftFeedback[id] = { kind, text };
}

function draftFeedbackHtml(id) {
  const fb = draftFeedback[id];
  if (!fb) return "";
  return `<p class="feedback ${fb.kind}" role="status">${esc(fb.text)}</p>`;
}

// One draft action (approve / post-now / reject / regenerate):
// always leaves visible per-draft feedback. successText may be a
// string or a function of the response body. On a quality block the
// exact reasons are shown; on a network failure the user is told
// nothing changed. Never a silent no-op.
async function runDraftAction(id, action, { successText, blockedText } = {}) {
  try {
    const res = await api(`/api/drafts/${encodeURIComponent(id)}/${action}`, "POST");
    if (res.error) {
      const detail = res.quality?.reasons?.length ? res.quality.reasons.join(" ") : res.error;
      setDraftFeedback(id, "error", `${blockedText ?? "Blocked"}: ${detail}`);
    } else {
      setDraftFeedback(id, "ok", typeof successText === "function" ? successText(res) : (successText ?? "Done."));
    }
  } catch (err) {
    setDraftFeedback(id, "error", `Couldn't reach the server (${err.message}) — nothing changed. Try again.`);
  }
  await refresh();
}

function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

// Human-readable source labels for pick/draft cards. Every
// collector stamps `source` on its picks (src/picks.js) and the API
// returns it, so a card can always say where the idea came from.
// Unknown sources are title-cased from the slug instead of shown raw.
const SOURCE_LABELS = {
  fixture: "Instagram (example)",
  "youtube-example": "YouTube (example)",
  "news-example": "News (example)",
  "reddit-example": "Reddit (example)",
};
function sourceLabel(source) {
  if (!source) return "";
  if (SOURCE_LABELS[source]) return SOURCE_LABELS[source];
  return String(source).replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

// --- Niches (see src/niches.js) ---
// The Niches view is the single source of truth for niche labels
// and destination channels: GET /api/niches returns them with live
// counts. Pick/draft/posted loaders share this cache so a card can
// show "Niche: Finance · Goes to: ..." without a second source of
// truth. Falls back to a capitalised id when the endpoint has not
// answered yet — never a blank niche.
let nichesById = null;

async function ensureNiches() {
  if (nichesById) return nichesById;
  try {
    const res = await api("/api/niches");
    nichesById = {};
    for (const n of res.niches ?? []) nichesById[n.id] = n;
  } catch {
    nichesById = {};
  }
  return nichesById;
}

function nicheLabel(id) {
  const n = nichesById?.[id];
  if (n) return n.label;
  return id ? id.charAt(0).toUpperCase() + id.slice(1) : "General";
}

function goesToText(id) {
  const n = nichesById?.[id];
  if (!n) return "";
  return `Goes to: ${n.label} → ${n.channels.instagram} (Instagram) + ${n.channels.youtube} (YouTube)`;
}

async function loadNiches() {
  // Niches: one card per niche — source pages, destination
  // channels (example names until real accounts connect) and live
  // counts, so the user can see at a glance which niche a reel is
  // for and where it will go.
  const res = await api("/api/niches");
  nichesById = {};
  for (const n of res.niches ?? []) nichesById[n.id] = n;
  $("niches").innerHTML = (res.niches ?? []).map((n) => `
    <div class="pick">
      <div>
        <h3>${esc(n.label)}</h3>
        <p class="muted">${esc(n.blurb ?? "")}</p>
        <p>Source pages: ${(n.pages ?? []).map((p) => esc(p)).join(", ") || "none yet"}</p>
        <p>Goes to: <strong>${esc(n.channels.instagram)}</strong> (Instagram) + <strong>${esc(n.channels.youtube)}</strong> (YouTube) <span class="muted small">— example channel names</span></p>
        <p class="muted small">${n.picked} picked of ${n.picks} ideas · ${n.drafts} draft${n.drafts === 1 ? "" : "s"} (${n.waiting} waiting, ${n.approved} approved, ${n.posted} posted, ${n.rejected} rejected)</p>
      </div>
    </div>`).join("") || `<p class="muted">No niches yet.</p>`;
}

// --- Per-view loaders (each keeps its old rendering + handlers) ---

async function loadStatus() {
  const status = await api("/api/status");
  $("status-line").textContent =
    `${status.approvalsInRow}/${status.autopilotUnlockStreak} approvals in a row` +
    (status.autopilotUnlocked ? " — autopilot unlocked" : " — autopilot locked") +
    ` · next post ${status.nextPostingTime}` +
    (status.lastRunAt ? ` · last run ${new Date(status.lastRunAt).toLocaleString()}` : "");
  const badge = $("autopilot-badge");
  badge.textContent = status.autopilot ? "Autopilot on" : "Autopilot off";
  badge.classList.toggle("on", status.autopilot);
  // Autopilot controls live on Dashboard and Drafts — keep both in sync.
  for (const id of ["autopilot-btn", "autopilot-btn-drafts"]) {
    const btn = $(id);
    btn.disabled = !status.autopilot && !status.autopilotUnlocked;
    btn.textContent = status.autopilot ? "Switch off autopilot" : "Switch on autopilot";
  }
  for (const id of ["approve-next-btn", "approve-next-btn-drafts"]) {
    $(id).hidden = !status.autopilot;
  }
  return status;
}

// Honest AI status label, from GET /api/ai/status. The label always
// matches the payload's mode: "in-app" when no MODEL_API_KEY is set
// (the live path is never attempted then), "live" only when a key is
// configured. Never show "live" without a configured key.
function aiStatusLabel(ai) {
  if (!ai || typeof ai !== "object") return "Muse AI: unknown — could not read the AI provider status.";
  if (ai.mode === "live") {
    return `Muse AI: live (Meta Model API${ai.model ? `, model ${ai.model}` : ""})`;
  }
  if (ai.mode === "in-app") {
    return "Muse AI: in-app — no API key set; live only with MODEL_API_KEY";
  }
  return `Muse AI: ${ai.mode ?? "unknown"} — see /api/ai/status for details.`;
}

async function loadDashboard() {
  // Dashboard: real counts from state + the Muse insights note.
  // Per-reel views are example / fixture views, never real analytics.
  const [d, ai] = await Promise.all([api("/api/dashboard"), api("/api/ai/status")]);
  $("dashboard").innerHTML = `
    <p><strong>${d.picksToday}</strong> pick${d.picksToday === 1 ? "" : "s"} today (${d.picksSkipped} skipped) ·
    <strong>${d.draftsTotal ?? 0}</strong> drafts ·
    <strong>${d.draftsByStatus.waiting ?? 0}</strong> waiting ·
    <strong>${d.draftsByStatus.approved ?? 0}</strong> approved/scheduled ·
    <strong>${d.postedDrafts ?? 0}</strong> posted-now ·
    <strong>${d.postedCrossPosts ?? 0}</strong> simulated cross-posts live ·
    <strong>${d.inProduction}</strong> rendering ·
    streak <strong>${d.approvalStreak}/${d.autopilotUnlockStreak}</strong> ·
    autopilot <strong>${d.autopilot ? "on" : "off"}</strong></p>
    <p class="muted">Muse: ${esc(d.insights ?? "")}</p>
    <p class="muted small">${esc(aiStatusLabel(ai))}</p>
    <h3>Per niche</h3>
    <ul>${(d.perNiche ?? []).map((n) => `<li><strong>${esc(n.label)}</strong> — ${n.picked} picked of ${n.picks} ideas · ${n.drafts} draft${n.drafts === 1 ? "" : "s"} (${n.waiting} waiting, ${n.approved} approved, ${n.posted} posted, ${n.rejected} rejected) · goes to ${esc(n.channels.instagram)} + ${esc(n.channels.youtube)}</li>`).join("") || `<li class="muted">No niches yet.</li>`}</ul>
    <h3>Per page</h3>
    <ul>${Object.values(d.perPage ?? {}).map((pg) => `<li><strong>${esc(pg.page)}</strong> — ${pg.picked} picked of ${pg.picks} ideas · ${pg.drafts} draft${pg.drafts === 1 ? "" : "s"} (${pg.waiting} waiting, ${pg.approved} approved, ${pg.posted} posted, ${pg.rejected} rejected)</li>`).join("") || `<li class="muted">No picks yet.</li>`}</ul>
    <h3>Per-reel views <span class="muted">— example / fixture views, not real analytics</span></h3>
    <ul>${(d.perReelViews ?? []).map((r) => `<li>${esc(r.title)} — ${esc(r.page ?? "")}: ${r.views ?? "—"} example views, ${r.score}x (${r.status})</li>`).join("")}</ul>`;
}

async function loadConnections() {
  // Connections (simulated): add / pause / resume / disconnect.
  await ensureNiches();
  const connsRes = await api("/api/connections");
  const conns = connsRes.connections ?? [];
  $("connections").innerHTML = conns.length
    ? conns.map((c) => `
      <div class="pick">
        <div>
          <h3>${esc(c.platform)} — ${esc(c.accountName)}</h3>
          <p>Niche: <strong>${esc(nicheLabel(c.niche ?? "general"))}</strong> · ${c.pageName ? `Page: ${esc(c.pageName)} · ` : ""}Status: <strong>${esc(c.status)}</strong> ·
          token: ${c.token ? "<em>simulated token stored</em>" : "<strong>deleted</strong>"}${c.tokenDeletedAt ? ` (deleted ${new Date(c.tokenDeletedAt).toLocaleString()})` : ""}</p>
          <p class="muted small">Simulated connection — no real OAuth; never a real credential. Pausing this pauses only this niche's ${esc(c.platform)} posts.</p>
        </div>
        <span class="actions">
          ${c.status === "connected" ? `<button data-conn-pause="${esc(c.id)}">Pause</button>` : ""}
          ${c.status === "paused" ? `<button data-conn-resume="${esc(c.id)}">Resume</button>` : ""}
          ${c.status !== "disconnected" ? `<button data-conn-disconnect="${esc(c.id)}">Disconnect (deletes token)</button>` : ""}
        </span>
      </div>`).join("")
    : `<p class="muted">No connections yet — every niche posts as simulated until one of its channels is added and paused.</p>`;

  document.querySelectorAll("[data-conn-pause]").forEach((b) =>
    b.addEventListener("click", async () => {
      const res = await api(`/api/connections/${encodeURIComponent(b.dataset.connPause)}/pause`, "POST");
      if (res.error) alert(res.error);
      refresh();
    }));
  document.querySelectorAll("[data-conn-resume]").forEach((b) =>
    b.addEventListener("click", async () => {
      const res = await api(`/api/connections/${encodeURIComponent(b.dataset.connResume)}/resume`, "POST");
      if (res.error) alert(res.error);
      refresh();
    }));
  document.querySelectorAll("[data-conn-disconnect]").forEach((b) =>
    b.addEventListener("click", async () => {
      const res = await api(`/api/connections/${encodeURIComponent(b.dataset.connDisconnect)}/disconnect`, "POST");
      if (res.error) alert(res.error);
      else alert("Disconnected — the simulated token was deleted right away.");
      refresh();
    }));
}

async function loadPermissions() {
  // Permissions: least-access scopes — what the app can do, what it
  // never does, and each connection's granted scopes.
  const p = await api("/api/permissions");
  $("permissions").innerHTML = `
    <p>${esc(p.guarantee ?? "")}</p>
    <h3>Allowed</h3>
    <ul>${(p.allowed ?? []).map((s) => `<li><strong>${esc(s.label)}</strong> <code>${esc(s.scope)}</code> — ${esc(s.detail)}</li>`).join("")}</ul>
    <h3>Never — this app does not do these, and never asks for them</h3>
    <ul>${(p.never ?? []).map((s) => `<li><strong>${esc(s.label)}</strong> <code>${esc(s.scope)}</code> — ${esc(s.detail)}</li>`).join("")}</ul>
    <h3>Per connection</h3>
    ${(p.connections ?? []).length
      ? `<ul>${p.connections.map((c) => `<li><strong>${esc(c.platform)} — ${esc(c.accountName)}</strong> (${esc(c.status)}) — scopes: ${(c.scopes ?? []).map((s) => `<code>${esc(s)}</code>`).join(", ") || "none"}${c.canPost ? "" : " · cannot post"}${c.tokenDeleted ? " · token deleted" : ""}</li>`).join("")}</ul>`
      : `<p class="muted">No connections yet — both platforms post as simulated until one is added.</p>`}
    <p class="muted small">Simulated connections — no real OAuth; scopes are declared on simulated connections, never real credentials.</p>`;
}

async function loadPosted() {
  // Posted: simulated cross-post records, one per platform.
  await ensureNiches();
  const postedRes = await api("/api/posted");
  const posted = postedRes.posted ?? [];
  $("posted").innerHTML = posted.length
    ? posted.map((r) => `
      <div class="pick">
        <div>
          <h3>${esc(r.title)}</h3>
          <p>${esc(r.platform)} — <strong>${esc(r.status)}</strong>${r.niche ? ` · Niche: ${esc(nicheLabel(r.niche))}` : ""}${r.channel ? ` · Channel: ${esc(r.channel)}` : ""}${r.scheduledFor ? ` · scheduled for ${esc(r.scheduledFor)}` : ""}${r.postedAt ? ` · posted ${new Date(r.postedAt).toLocaleString()}` : ""}${r.reason ? ` · ${esc(r.reason)}` : ""}</p>
          <p class="muted small">Simulated — nothing was really uploaded.</p>
          ${r.copy ? `<details><summary>${esc(r.platform)} copy (Muse)</summary><p>${esc(r.copy.caption ?? r.copy.description ?? "")}</p></details>` : ""}
          ${r.platform === "youtube" && r.settings ? `
            <div class="yt-settings">
              <h4>YouTube Shorts settings <span class="muted small">— simulated upload</span></h4>
              <p class="small">Title: ${esc(r.settings.title)}<br>
              Visibility: <strong>${esc(r.settings.visibility)}</strong> · Audience: ${r.settings.madeForKids ? "made for kids" : "not made for kids"}</p>
              ${r.settings.description ? `<details><summary>Description</summary><p class="small">${esc(r.settings.description)}</p></details>` : ""}
              ${r.status === "scheduled" ? `
                <form class="inline-form yt-edit" data-yt-edit="${esc(r.id)}">
                  <select data-yt-visibility aria-label="Visibility">
                    ${["unlisted", "public", "private"].map((v) => `<option value="${v}"${r.settings.visibility === v ? " selected" : ""}>${v}</option>`).join("")}
                  </select>
                  <label class="small"><input type="checkbox" data-yt-kids${r.settings.madeForKids ? " checked" : ""}> Made for kids</label>
                  <input type="text" data-yt-title value="${esc(r.settings.title)}" aria-label="YouTube title">
                  <button type="submit" class="secondary">Save YouTube settings</button>
                </form>
                <p class="muted small">Editable only while scheduled — locked once posted. Default visibility is unlisted (Unlisted-first).</p>`
              : `<p class="muted small">Settings locked — this record is ${esc(r.status)}.</p>`}
            </div>` : ""}
        </div>
      </div>`).join("")
    : `<p class="muted">Nothing posted yet.</p>`;

  document.querySelectorAll("[data-yt-edit]").forEach((f) =>
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const id = f.dataset.ytEdit;
      const body = {
        visibility: f.querySelector("[data-yt-visibility]").value,
        madeForKids: f.querySelector("[data-yt-kids]").checked,
        title: f.querySelector("[data-yt-title]").value,
      };
      const res = await api(`/api/posted/${encodeURIComponent(id)}/youtube-settings`, "PATCH", body);
      if (res.error) alert(res.error);
      refresh();
    }));
}

async function loadPicks() {
  await ensureNiches();
  const picksRes = await api("/api/picks");
  const allPicks = picksRes.picks ?? [];
  // Niche filter first, then page: a niche is the topic; a page is
  // one voice inside it. Filter options never show a blank niche
  // or page — bad data is for the hygiene repair, not a filter.
  const niches = [...new Set(allPicks.map((p) => p.niche ?? "general"))].filter(Boolean).sort();
  const nicheFilter = $("picks-niche-filter");
  nicheFilter.innerHTML =
    `<option value="all">All niches</option>` +
    niches.map((n) => `<option value="${esc(n)}"${picksNicheFilter === n ? " selected" : ""}>${esc(nicheLabel(n))}</option>`).join("");
  nicheFilter.onchange = () => { picksNicheFilter = nicheFilter.value; loadPicks(); };
  // Filter options never show a blank/undefined page — a pick with
  // no page is bad data for the hygiene repair, not a filter choice.
  const pages = [...new Set(allPicks.map((p) => p.page))].filter(Boolean).sort();
  const filter = $("picks-page-filter");
  filter.innerHTML =
    `<option value="all">All pages</option>` +
    pages.map((pg) => `<option value="${esc(pg)}"${picksPageFilter === pg ? " selected" : ""}>${esc(pg)}</option>`).join("");
  filter.onchange = () => { picksPageFilter = filter.value; loadPicks(); };
  const picks = allPicks
    .filter((p) => picksNicheFilter === "all" || (p.niche ?? "general") === picksNicheFilter)
    .filter((p) => picksPageFilter === "all" || p.page === picksPageFilter);
  $("picks").innerHTML = picks.length
    ? picks.map((p) => `
      <div class="pick">
        <div class="score">${p.score}x</div>
        <div>
          <h3>${esc(p.title)}</h3>
          <p>${esc(p.format)}, ${p.durationS} seconds · ${esc(p.page)}${p.source ? ` · Source: ${esc(sourceLabel(p.source))}` : ""}</p>
          <p class="muted small">Niche: ${esc(nicheLabel(p.niche ?? "general"))}${goesToText(p.niche ?? "general") ? ` · ${esc(goesToText(p.niche ?? "general"))}` : ""}</p>
          <p class="muted">${esc(p.why)}</p>
        </div>
        <span class="verdict ${p.status}">${p.status === "picked" ? "Picked" : "Skipped"}</span>
      </div>`).join("")
    : `<p class="muted">No picks yet — run today's picks.</p>`;
}

async function loadDrafts() {
  await ensureNiches();
  const [status, draftsRes] = await Promise.all([api("/api/status"), api("/api/drafts")]);
  const allDrafts = draftsRes.drafts ?? [];
  // A render can fail (or finish) between the click and the refresh:
  // never let a stale "Render started" banner sit next to the draft's
  // real render outcome. Reconcile stored feedback with renderStatus
  // on every render of the drafts view, so a fast failure (e.g.
  // FFmpeg missing on the machine) shows the failure, not the
  // "started" message it raced with.
  for (const d of allDrafts) {
    const fb = draftFeedback[d.id];
    if (fb && fb.text.startsWith("Render started in the background")) {
      if (d.renderStatus === "failed") setDraftFeedback(d.id, "error", `Render failed: ${d.renderError ?? "unknown error"}`);
      else if (d.renderStatus === "done") setDraftFeedback(d.id, "ok", `Rendered (demo background — replace with real footage before publishing): ${d.renderMp4 ?? ""}`);
    }
  }
  // Niche filter first, then page — same order as Picks.
  const draftNiches = [...new Set(allDrafts.map((d) => d.niche ?? "general"))].filter(Boolean).sort();
  const nicheFilter = $("drafts-niche-filter");
  nicheFilter.innerHTML =
    `<option value="all">All niches</option>` +
    draftNiches.map((n) => `<option value="${esc(n)}"${draftsNicheFilter === n ? " selected" : ""}>${esc(nicheLabel(n))}</option>`).join("");
  nicheFilter.onchange = () => { draftsNicheFilter = nicheFilter.value; loadDrafts(); };
  // Filter options never show a blank/undefined page — a draft with
  // no page is bad data for the hygiene repair, not a filter choice.
  const pages = [...new Set(allDrafts.map((d) => d.page))].filter(Boolean).sort();
  const filter = $("drafts-page-filter");
  filter.innerHTML =
    `<option value="all">All pages</option>` +
    pages.map((pg) => `<option value="${esc(pg)}"${draftsPageFilter === pg ? " selected" : ""}>${esc(pg)}</option>`).join("");
  filter.onchange = () => { draftsPageFilter = filter.value; loadDrafts(); };
  const drafts = allDrafts
    .filter((d) => draftsNicheFilter === "all" || (d.niche ?? "general") === draftsNicheFilter)
    .filter((d) => draftsPageFilter === "all" || d.page === draftsPageFilter);
  $("drafts").innerHTML = drafts.length
    ? drafts.map((d) => `
      <div class="draft">
        <h3>${esc(d.title)}</h3>
        <p>${esc(d.shape)}, ${d.durationS} seconds · ${d.score}x${d.page ? ` · ${esc(d.page)}` : ""}${d.source ? ` · Source: ${esc(sourceLabel(d.source))}` : ""}</p>
        <p class="muted small">Niche: ${esc(nicheLabel(d.niche ?? "general"))}${goesToText(d.niche ?? "general") ? ` · ${esc(goesToText(d.niche ?? "general"))}` : ""}</p>
        <p class="muted">Hook: “${esc(d.hook)}”</p>
        ${d.style ? `<p class="muted small">Style: ${esc(d.style.tone)}</p>` : ""}
        ${d.quality ? `<p class="small">Quality (Muse): <strong>${esc(d.quality.verdict)}</strong> — ${esc(d.quality.verdictLine)}${d.quality.blocked ? " Posting is blocked." : ""}</p>` : ""}
        ${d.quality?.originality ? `<p class="small">Inspiration: ${d.quality.originality.sourceUrl ? `<a href="${esc(d.quality.originality.sourceUrl)}">${esc(d.quality.originality.sourceId ?? d.pickId ?? "source reel")}</a>` : `<code>${esc(d.quality.originality.sourceId ?? d.pickId ?? "unknown")}</code>`} — inspiration only, topic + shape borrowed, footage never copied. Originality: <strong>${d.quality.originality.pass ? "pass" : "fail"}</strong>${d.quality.originality.pass ? "" : ` — ${esc(d.quality.originality.detail)}`}</p>` : (d.pickId ? `<p class="small">Inspiration: <code>${esc(d.pickId)}</code> — inspiration only, topic + shape borrowed, footage never copied.</p>` : "")}
        ${d.script
          ? `<div class="script-block"><h4>Script</h4>
               ${d.beats?.length ? `<ol class="beats">${d.beats.map((b) => `<li>${esc(b)}</li>`).join("")}</ol>` : ""}
               <p>${esc(d.script)}</p></div>`
          : `<p class="missing">No script yet — regenerate</p>`}
        ${d.captions?.lines?.length
          ? `<div class="script-block"><h4>Caption plan — 9:16, word-timed</h4>
               <p class="muted small">${esc(d.captions.note ?? "")}</p>
               <ul class="caps">${d.captions.lines.map((l) => `<li><code>${l.start.toFixed(2)}–${l.end.toFixed(2)}s</code> ${esc(l.text)}</li>`).join("")}</ul></div>`
          : `<p class="missing">No caption plan yet — regenerate</p>`}
        ${d.history?.length ? `<details><summary>Lifecycle — ${d.history.length} event${d.history.length === 1 ? "" : "s"}</summary>
          <ul class="caps">${d.history.map((h) => `<li><code>${new Date(h.at).toLocaleString()}</code> <strong>${esc(h.event)}</strong>${h.detail ? ` — ${esc(h.detail)}` : ""}</li>`).join("")}</ul>
        </details>` : ""}
        ${d.renderStatus ? `<p class="muted small">Render: ${esc(d.renderStatus)}${d.renderStatus === "done" && d.renderMp4 ? ` — <a href="/renders/${encodeURIComponent(d.renderMp4.split(/[\\/]/).pop())}" target="_blank" rel="noopener">Open video</a> (${esc(d.renderMp4)})` : ""}${d.renderStatus === "failed" && d.renderError ? ` — ${esc(d.renderError)}` : ""}</p>` : ""}
        ${draftFeedbackHtml(d.id)}
        ${d.status === "waiting"
          ? `<div class="actions">
               <button class="primary" data-post-now="${esc(d.id)}">Post now</button>
               <button data-approve="${esc(d.id)}">Approve for ${esc(status.nextPostingTime)}</button>
               <button data-reject="${esc(d.id)}">Reject</button>
               <button data-regenerate="${esc(d.id)}">Regenerate script + captions</button>
               <button data-render="${esc(d.id)}">Render captions</button>
             </div>`
          : `<p class="done">${draftDoneText(d)}</p>
             ${!d.script || !d.captions?.lines?.length
               ? `<div class="actions"><button data-regenerate="${esc(d.id)}">Regenerate script + captions</button></div>`
               : ""}
             ${d.status === "approved" || d.status === "posted-now"
               ? `<div class="actions"><button data-render="${esc(d.id)}">Render captions</button></div>`
               : ""}`}
      </div>`).join("")
    : `<p class="muted">No drafts yet — run today's picks.</p>`;

  document.querySelectorAll("[data-approve]").forEach((b) =>
    b.addEventListener("click", () =>
      runDraftAction(b.dataset.approve, "approve", {
        successText: `Approved for ${status.nextPostingTime}.`,
        blockedText: "Approve blocked by the Muse quality review",
      })));
  document.querySelectorAll("[data-post-now]").forEach((b) =>
    b.addEventListener("click", () =>
      runDraftAction(b.dataset.postNow, "post-now", {
        successText: "Posted now (simulated — no real posting in v1).",
        blockedText: "Post now blocked by the Muse quality review",
      })));
  document.querySelectorAll("[data-reject]").forEach((b) =>
    b.addEventListener("click", () =>
      runDraftAction(b.dataset.reject, "reject", { successText: "Rejected." })));
  document.querySelectorAll("[data-regenerate]").forEach((b) =>
    b.addEventListener("click", () =>
      runDraftAction(b.dataset.regenerate, "regenerate", {
        successText: (res) => `Regenerated script + caption plan (${res.captionLines} caption lines).`,
        blockedText: "Regenerate failed",
      })));
  document.querySelectorAll("[data-render]").forEach((b) =>
    b.addEventListener("click", async () => {
      const id = b.dataset.render;
      b.disabled = true;
      b.textContent = "Rendering…";
      try {
        const res = await api(`/api/drafts/${encodeURIComponent(id)}/render`, "POST");
        if (res.status === "rendering" && !res.error) setDraftFeedback(id, "ok", "Render started in the background (takes ~2x realtime) — refresh in a bit; the draft will show Rendered when done. Demo background — replace with real footage before publishing.");
        else if (res.status === "rendering") setDraftFeedback(id, "error", "Render already in progress for this draft — refresh in a bit.");
        else if (res.error) setDraftFeedback(id, "error", `Render failed: ${res.error}`);
        else setDraftFeedback(id, "ok", `Rendered (demo background — replace with real footage before publishing): ${res.mp4}`);
      } catch (err) {
        setDraftFeedback(id, "error", `Couldn't reach the server (${err.message}) — nothing changed. Try again.`);
      }
      await refresh();
    }));

  // A render runs in the background: keep the card fresh without the
  // user having to hit refresh — re-load drafts every 10s while any
  // render is still running, only while the Drafts view is open. One
  // timer at a time; a manual refresh replaces it, and it stops on
  // its own once nothing is rendering anymore.
  clearTimeout(draftsPollTimer);
  draftsPollTimer = null;
  if (currentView === "drafts" && allDrafts.some((d) => d.renderStatus === "rendering")) {
    draftsPollTimer = setTimeout(loadDrafts, 10000);
  }
}

async function loadBrains() {
  // Brains: designer guidelines + one style card per page.
  const brains = await api("/api/brains");
  $("brains").innerHTML = `
    <h3>Designer brain</h3>
    <ul>${(brains.designer?.brandGuidelines ?? []).map((g) => `<li>${esc(g)}</li>`).join("")}</ul>
    ${Object.values(brains.pages ?? {}).filter((p) => p.handle).map((p) => `
      <h3>${esc(p.handle)}</h3>
      <p class="muted">${esc(p.tone)}</p>
      <p class="small">Formats: ${esc((p.formats ?? []).join(", "))}</p>
      <p class="small">Hooks that worked: ${(p.hooksThatWorked ?? []).map((h) => `“${esc(h)}”`).join(" · ")}</p>
      ${(p.learned ?? []).length ? `<p class="small">Learned from your decisions: ${(p.learned ?? []).map((n) => esc(n)).join(" · ")}</p>` : ""}
      ${(p.rejectedTopics ?? []).length ? `<p class="small">Topics to avoid (rejected): ${(p.rejectedTopics ?? []).map((t) => esc(t)).join(" · ")}</p>` : ""}`).join("")}`;
}

// Reload every view's data (used after an action, so hidden views are
// fresh when opened next). A failed loader (e.g. the server went
// away mid-refresh) must not become an unhandled rejection that
// swallows the feedback an action just set — log it and keep the
// last good render on screen.
async function refresh() {
  try {
    await Promise.all([
      loadStatus(), loadDashboard(), loadNiches(), loadPicks(), loadDrafts(),
      loadBrains(), loadConnections(), loadPosted(), loadPermissions(),
    ]);
  } catch (err) {
    console.error("refresh failed:", err);
  }
}

// --- View switching ---

const VIEW_LOADERS = {
  dashboard: loadDashboard,
  niches: loadNiches,
  picks: loadPicks,
  drafts: loadDrafts,
  posted: loadPosted,
  brains: loadBrains,
  connections: loadConnections,
  permissions: loadPermissions,
};

function showView(name, { pushHash = true } = {}) {
  if (!VIEWS.includes(name)) name = "dashboard";
  currentView = name;
  document.querySelectorAll("[data-view]").forEach((s) => { s.hidden = s.dataset.view !== name; });
  document.querySelectorAll("[data-view-link]").forEach((a) => {
    const active = a.dataset.viewLink === name;
    a.classList.toggle("is-active", active);
    if (a.classList.contains("nav-link")) {
      if (active) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    }
  });
  if (pushHash && location.hash !== `#${name}`) history.replaceState(null, "", `#${name}`);
  // Status (badge, autopilot buttons) lives in the header, so it loads
  // on every view switch; the view loads its own data.
  loadStatus();
  VIEW_LOADERS[name]();
}

document.querySelectorAll("[data-view-link]").forEach((a) =>
  a.addEventListener("click", (e) => {
    e.preventDefault();
    showView(a.dataset.viewLink);
  }));

window.addEventListener("hashchange", () => {
  showView(location.hash.slice(1), { pushHash: false });
});

// Drafts made before scripts/caption plans existed have no scheduledFor;
// older "approved" drafts just say Approved.
function draftDoneText(d) {
  if (d.status === "approved") return `Approved ✓${d.scheduledFor ? ` for ${esc(d.scheduledFor)}` : ""}${d.approvedBy === "autopilot" ? " (autopilot)" : ""}`;
  if (d.status === "posted-now") return "Posted now (simulated — no real posting yet)";
  return "Rejected";
}

// --- Shared actions (nav + in-view buttons do the same thing) ---

async function runPicks(btn) {
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Picking…";
  await api("/api/picks/run", "POST");
  btn.disabled = false;
  btn.textContent = label;
  refresh();
}

async function toggleAutopilot() {
  const res = await api("/api/autopilot/toggle", "POST");
  if (!res.ok) alert(res.reason || "Autopilot is locked.");
  refresh();
}

async function approveNext() {
  const res = await api("/api/autopilot/approve-next", "POST");
  if (!res.ok) alert(res.reason || "Nothing to approve.");
  refresh();
}

$("run-btn").addEventListener("click", (e) => runPicks(e.currentTarget));
$("run-btn-picks").addEventListener("click", (e) => runPicks(e.currentTarget));
$("autopilot-btn").addEventListener("click", toggleAutopilot);
$("autopilot-btn-drafts").addEventListener("click", toggleAutopilot);
$("approve-next-btn").addEventListener("click", approveNext);
$("approve-next-btn-drafts").addEventListener("click", approveNext);

// Connections form (simulated — no real OAuth).
$("conn-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const niche = $("conn-niche").value;
  const platform = $("conn-platform").value;
  const accountName = $("conn-account").value.trim();
  const pageName = $("conn-page").value.trim();
  if (!accountName) { alert("Enter an account / Page name."); return; }
  const res = await api("/api/connections", "POST", { niche, platform, accountName, pageName: pageName || undefined });
  if (res.error) alert(res.error);
  else alert(`Simulated ${platform} connection added for ${niche} — the token is simulated, never real.`);
  $("conn-account").value = "";
  $("conn-page").value = "";
  refresh();
});

// Data deletion: request a code, check it, confirm (confirm deletes
// stored data — state, brains, connections, renders).
$("deletion-request-btn").addEventListener("click", async () => {
  const res = await api("/api/data-deletion/request", "POST");
  $("deletion-request-result").textContent = res.code
    ? `Your confirmation code is ${res.code} — keep it. Expires ${new Date(res.expiresAt).toLocaleString()}.`
    : (res.error || "Request failed.");
  if (res.code) $("deletion-code").value = res.code;
});

$("deletion-check-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const code = $("deletion-code").value.trim();
  if (!code) { alert("Enter a confirmation code."); return; }
  const res = await api(`/api/data-deletion/check?code=${encodeURIComponent(code)}`);
  $("deletion-check-result").textContent = res.found
    ? `Request ${res.code}: ${res.status}${res.completedAt ? ` (completed ${new Date(res.completedAt).toLocaleString()})` : ` (created ${new Date(res.createdAt).toLocaleString()}, expires ${new Date(res.expiresAt).toLocaleString()})`}.`
    : "No deletion request with that code.";
});

$("deletion-confirm-btn").addEventListener("click", async () => {
  const code = $("deletion-code").value.trim();
  if (!code) { alert("Enter a confirmation code first."); return; }
  if (!confirm(`This deletes your stored data (drafts, picks, brains, connections, renders). The code ${code} will be marked completed. Continue?`)) return;
  const res = await api("/api/data-deletion/confirm", "POST", { code });
  if (res.error) { alert(res.error); return; }
  alert(`Data deleted: ${(res.deleted ?? []).join(", ") || "nothing stored"}. The page will refresh with a fresh start.`);
  refresh();
});

// Default view is Dashboard; a #hash deep-links to another view.
showView(location.hash.slice(1) || "dashboard", { pushHash: false });
