// UI talks to the server only through /api/* — it knows nothing about
// scoring, collectors or storage. That is what keeps it loosely coupled.
const $ = (id) => document.getElementById(id);

async function api(path, method = "GET") {
  const res = await fetch(path, { method });
  return res.json();
}

function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

async function refresh() {
  const [status, picksRes, draftsRes, brainsRes] = await Promise.all([
    api("/api/status"), api("/api/picks"), api("/api/drafts"), api("/api/brains"),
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
        ${d.script ? `<details><summary>Script</summary><p>${esc(d.script)}</p></details>` : ""}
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
    b.addEventListener("click", async () => { await api(`/api/drafts/${encodeURIComponent(b.dataset.approve)}/approve`, "POST"); refresh(); }));
  document.querySelectorAll("[data-post-now]").forEach((b) =>
    b.addEventListener("click", async () => { await api(`/api/drafts/${encodeURIComponent(b.dataset.postNow)}/post-now`, "POST"); refresh(); }));
  document.querySelectorAll("[data-reject]").forEach((b) =>
    b.addEventListener("click", async () => { await api(`/api/drafts/${encodeURIComponent(b.dataset.reject)}/reject`, "POST"); refresh(); }));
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

refresh();
