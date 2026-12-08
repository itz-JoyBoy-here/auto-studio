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
  const [status, picksRes, draftsRes] = await Promise.all([
    api("/api/status"), api("/api/picks"), api("/api/drafts"),
  ]);

  $("status-line").textContent =
    `${status.approvalsInRow}/${status.autopilotUnlockStreak} approvals in a row` +
    (status.autopilotUnlocked ? " — autopilot unlocked" : " — autopilot locked") +
    (status.lastRunAt ? ` · last run ${new Date(status.lastRunAt).toLocaleString()}` : "");
  const badge = $("autopilot-badge");
  badge.textContent = status.autopilot ? "Autopilot on" : "Autopilot off";
  badge.classList.toggle("on", status.autopilot);
  $("autopilot-btn").disabled = !status.autopilot && !status.autopilotUnlocked;
  $("autopilot-btn").textContent = status.autopilot ? "Switch off autopilot" : "Switch on autopilot";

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
        <p>${esc(d.shape)}, ${d.durationS} seconds · ${d.score}x</p>
        <p class="muted">Hook: “${esc(d.hook)}”</p>
        ${d.status === "waiting"
          ? `<div class="actions">
               <button class="primary" data-approve="${esc(d.id)}">Approve</button>
               <button data-reject="${esc(d.id)}">Reject</button>
             </div>`
          : `<p class="done">${d.status === "approved" ? "Approved ✓" : "Rejected"}</p>`}
      </div>`).join("")
    : `<p class="muted">No drafts yet — run today's picks.</p>`;

  document.querySelectorAll("[data-approve]").forEach((b) =>
    b.addEventListener("click", async () => { await api(`/api/drafts/${encodeURIComponent(b.dataset.approve)}/approve`, "POST"); refresh(); }));
  document.querySelectorAll("[data-reject]").forEach((b) =>
    b.addEventListener("click", async () => { await api(`/api/drafts/${encodeURIComponent(b.dataset.reject)}/reject`, "POST"); refresh(); }));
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

refresh();
