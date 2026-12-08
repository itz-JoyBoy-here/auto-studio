// UI talks to the server only through /api/* — it knows nothing about
// scoring, collectors or storage. That is what keeps it loosely coupled.
const $ = (id) => document.getElementById(id);

async function api(path, method = "GET", body) {
  const res = await fetch(path, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json();
}

function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

async function refresh() {
  const [status, picksRes, draftsRes, brainsRes, dashboardRes, connsRes, postedRes] = await Promise.all([
    api("/api/status"), api("/api/picks"), api("/api/drafts"), api("/api/brains"),
    api("/api/dashboard"), api("/api/connections"), api("/api/posted"),
  ]);

  $("status-line").textContent =
    `${status.approvalsInRow}/${status.autopilotUnlockStreak} approvals in a row` +
    (status.autopilotUnlocked ? " — autopilot unlocked" : " — autopilot locked") +
    ` · next post ${status.nextPostingTime}` +
    (status.lastRunAt ? ` · last run ${new Date(status.lastRunAt).toLocaleString()}` : "");
  const badge = $("autopilot-badge");
  badge.textContent = status.autopilot ? "Autopilot on" : "Autopilot off";
  badge.classList.toggle("on", status.autopilot);
  $("autopilot-btn").disabled = !status.autopilot && !status.autopilotUnlocked;
  $("autopilot-btn").textContent = status.autopilot ? "Switch off autopilot" : "Switch on autopilot";
  $("approve-next-btn").hidden = !status.autopilot;

  // Dashboard: real counts from state + the Muse insights note.
  // Per-reel views are example / fixture views, never real analytics.
  const d = dashboardRes;
  $("dashboard").innerHTML = `
    <p><strong>${d.picksToday}</strong> pick${d.picksToday === 1 ? "" : "s"} today (${d.picksSkipped} skipped) ·
    <strong>${d.draftsByStatus.waiting ?? 0}</strong> waiting ·
    <strong>${d.draftsByStatus.approved ?? 0}</strong> approved/scheduled ·
    <strong>${d.postedDrafts ?? 0}</strong> posted-now ·
    <strong>${d.postedCrossPosts ?? 0}</strong> simulated cross-posts live ·
    <strong>${d.inProduction}</strong> rendering ·
    streak <strong>${d.approvalStreak}/${d.autopilotUnlockStreak}</strong> ·
    autopilot <strong>${d.autopilot ? "on" : "off"}</strong></p>
    <p class="muted">Muse: ${esc(d.insights ?? "")}</p>
    <h3>Per-reel views <span class="muted">— example / fixture views, not real analytics</span></h3>
    <ul>${(d.perReelViews ?? []).map((r) => `<li>${esc(r.title)} — ${esc(r.page)}: ${r.views ?? "—"} example views, ${r.score}x (${r.status})</li>`).join("")}</ul>`;

  // Connections (simulated): add / pause / resume / disconnect.
  const conns = connsRes.connections ?? [];
  $("connections").innerHTML = conns.length
    ? conns.map((c) => `
      <div class="pick">
        <div>
          <h3>${esc(c.platform)} — ${esc(c.accountName)}</h3>
          <p>${c.pageName ? `Page: ${esc(c.pageName)} · ` : ""}Status: <strong>${esc(c.status)}</strong> ·
          token: ${c.token ? "<em>simulated token stored</em>" : "<strong>deleted</strong>"}${c.tokenDeletedAt ? ` (deleted ${new Date(c.tokenDeletedAt).toLocaleString()})` : ""}</p>
          <p class="muted small">Simulated connection — no real OAuth; never a real credential.</p>
        </div>
        <span class="actions">
          ${c.status === "connected" ? `<button data-conn-pause="${esc(c.id)}">Pause</button>` : ""}
          ${c.status === "paused" ? `<button data-conn-resume="${esc(c.id)}">Resume</button>` : ""}
          ${c.status !== "disconnected" ? `<button data-conn-disconnect="${esc(c.id)}">Disconnect (deletes token)</button>` : ""}
        </span>
      </div>`).join("")
    : `<p class="muted">No connections yet — both platforms post as simulated until one is added and paused.</p>`;

  // Posted: simulated cross-post records, one per platform.
  const posted = postedRes.posted ?? [];
  $("posted").innerHTML = posted.length
    ? posted.map((r) => `
      <div class="pick">
        <div>
          <h3>${esc(r.title)}</h3>
          <p>${esc(r.platform)} — <strong>${esc(r.status)}</strong>${r.scheduledFor ? ` · scheduled for ${esc(r.scheduledFor)}` : ""}${r.postedAt ? ` · posted ${new Date(r.postedAt).toLocaleString()}` : ""}${r.reason ? ` · ${esc(r.reason)}` : ""}</p>
          <p class="muted small">Simulated — nothing was really uploaded.</p>
          ${r.copy ? `<details><summary>${esc(r.platform)} copy (Muse)</summary><p>${esc(r.copy.caption ?? r.copy.description ?? "")}</p></details>` : ""}
        </div>
      </div>`).join("")
    : `<p class="muted">Nothing posted yet.</p>`;

  $("picks").innerHTML = picksRes.picks.length
    ? picksRes.picks.map((p) => `
      <div class="pick">
        <div class="score">${p.score}x</div>
        <div>
          <h3>${esc(p.title)}</h3>
          <p>${esc(p.format)}, ${p.durationS} seconds · ${esc(p.page)}</p>
          <p class="muted">${esc(p.why)}</p>
        </div>
        <span class="verdict ${p.status}">${p.status === "picked" ? "Picked" : "Skipped"}</span>
      </div>`).join("")
    : `<p class="muted">No picks yet — run today's picks.</p>`;

  $("drafts").innerHTML = draftsRes.drafts.length
    ? draftsRes.drafts.map((d) => `
      <div class="draft">
        <h3>${esc(d.title)}</h3>
        <p>${esc(d.shape)}, ${d.durationS} seconds · ${d.score}x${d.page ? ` · ${esc(d.page)}` : ""}</p>
        <p class="muted">Hook: “${esc(d.hook)}”</p>
        ${d.style ? `<p class="muted small">Style: ${esc(d.style.tone)}</p>` : ""}
        ${d.quality ? `<p class="small">Quality (Muse): <strong>${esc(d.quality.verdict)}</strong> — ${esc(d.quality.verdictLine)}${d.quality.blocked ? " Posting is blocked." : ""}</p>` : ""}
        ${d.script ? `<details><summary>Script</summary><p>${esc(d.script)}</p></details>` : ""}
        ${d.history?.length ? `<details><summary>Lifecycle — ${d.history.length} event${d.history.length === 1 ? "" : "s"}</summary>
          <ul class="caps">${d.history.map((h) => `<li><code>${new Date(h.at).toLocaleString()}</code> <strong>${esc(h.event)}</strong>${h.detail ? ` — ${esc(h.detail)}` : ""}</li>`).join("")}</ul>
        </details>` : ""}
        ${d.captions ? `<details><summary>Caption plan — 9:16, word-timed</summary>
          <p class="muted small">${esc(d.captions.note)}</p>
          <ul class="caps">${d.captions.lines.map((l) => `<li><code>${l.start.toFixed(2)}–${l.end.toFixed(2)}s</code> ${esc(l.text)}</li>`).join("")}</ul>
        </details>` : ""}
        ${d.renderStatus ? `<p class="muted small">Render: ${esc(d.renderStatus)}${d.renderStatus === "done" && d.renderMp4 ? ` — ${esc(d.renderMp4)}` : ""}${d.renderStatus === "failed" && d.renderError ? ` — ${esc(d.renderError)}` : ""}</p>` : ""}
        ${d.status === "waiting"
          ? `<div class="actions">
               <button class="primary" data-post-now="${esc(d.id)}">Post now</button>
               <button data-approve="${esc(d.id)}">Approve for ${esc(status.nextPostingTime)}</button>
               <button data-reject="${esc(d.id)}">Reject</button>
               <button data-render="${esc(d.id)}">Render captions</button>
             </div>`
          : `<p class="done">${draftDoneText(d)}</p>`}
      </div>`).join("")
    : `<p class="muted">No drafts yet — run today's picks.</p>`;

  // Brains: designer guidelines + one style card per page.
  const brains = brainsRes;
  $("brains").innerHTML = `
    <h3>Designer brain</h3>
    <ul>${(brains.designer?.brandGuidelines ?? []).map((g) => `<li>${esc(g)}</li>`).join("")}</ul>
    ${Object.values(brains.pages ?? {}).map((p) => `
      <h3>${esc(p.handle)}</h3>
      <p class="muted">${esc(p.tone)}</p>
      <p class="small">Formats: ${esc((p.formats ?? []).join(", "))}</p>
      <p class="small">Hooks that worked: ${(p.hooksThatWorked ?? []).map((h) => `“${esc(h)}”`).join(" · ")}</p>`).join("")}`;

  document.querySelectorAll("[data-approve]").forEach((b) =>
    b.addEventListener("click", async () => {
      const res = await api(`/api/drafts/${encodeURIComponent(b.dataset.approve)}/approve`, "POST");
      if (res.error) alert(res.quality ? `Blocked by the Muse quality review:\n${res.quality.reasons.join("\n")}` : res.error);
      refresh();
    }));
  document.querySelectorAll("[data-post-now]").forEach((b) =>
    b.addEventListener("click", async () => {
      const res = await api(`/api/drafts/${encodeURIComponent(b.dataset.postNow)}/post-now`, "POST");
      if (res.error) alert(res.quality ? `Blocked by the Muse quality review:\n${res.quality.reasons.join("\n")}` : res.error);
      refresh();
    }));
  document.querySelectorAll("[data-reject]").forEach((b) =>
    b.addEventListener("click", async () => { await api(`/api/drafts/${encodeURIComponent(b.dataset.reject)}/reject`, "POST"); refresh(); }));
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
  document.querySelectorAll("[data-render]").forEach((b) =>
    b.addEventListener("click", async () => {
      b.disabled = true;
      b.textContent = "Rendering…";
      const res = await api(`/api/drafts/${encodeURIComponent(b.dataset.render)}/render`, "POST");
      if (res.status === "rendering" && !res.error) alert("Render started in the background (takes ~2x realtime) — refresh in a bit; the draft will show Rendered when done. Demo background — replace with real footage before publishing.");
      else if (res.status === "rendering") alert("Render already in progress for this draft — refresh in a bit.");
      else if (res.error) alert(`Render failed: ${res.error}`);
      else alert(`Rendered (demo background — replace with real footage before publishing):\n${res.mp4}`);
      refresh();
    }));
}

// Drafts made before scripts/caption plans existed have no scheduledFor;
// older "approved" drafts just say Approved.
function draftDoneText(d) {
  if (d.status === "approved") return `Approved ✓${d.scheduledFor ? ` for ${esc(d.scheduledFor)}` : ""}${d.approvedBy === "autopilot" ? " (autopilot)" : ""}`;
  if (d.status === "posted-now") return "Ready to post now — no real posting in v1";
  return "Rejected";
}

$("run-btn").addEventListener("click", async () => {
  $("run-btn").disabled = true;
  $("run-btn").textContent = "Picking…";
  await api("/api/picks/run", "POST");
  $("run-btn").disabled = false;
  $("run-btn").textContent = "Run today's picks";
  refresh();
});

$("autopilot-btn").addEventListener("click", async () => {
  const res = await api("/api/autopilot/toggle", "POST");
  if (!res.ok) alert(res.reason || "Autopilot is locked.");
  refresh();
});

$("approve-next-btn").addEventListener("click", async () => {
  const res = await api("/api/autopilot/approve-next", "POST");
  if (!res.ok) alert(res.reason || "Nothing to approve.");
  refresh();
});

// Connections form (simulated — no real OAuth).
$("conn-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const platform = $("conn-platform").value;
  const accountName = $("conn-account").value.trim();
  const pageName = $("conn-page").value.trim();
  if (!accountName) { alert("Enter an account / Page name."); return; }
  const res = await api("/api/connections", "POST", { platform, accountName, pageName: pageName || undefined });
  if (res.error) alert(res.error);
  else alert(`Simulated ${platform} connection added — the token is simulated, never real.`);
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

refresh();
