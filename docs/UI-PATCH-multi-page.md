# UI patch note — multi-page filter + per-page counts

For the verifier to apply to `public/` (do NOT apply by hand-editing the
API or server — the data is already exposed; this is a UI-only patch).

## Data already exposed — no server change needed

- `GET /api/picks` — every item carries `page` (e.g. `@financewala`),
  `source` (e.g. `fixture`, `youtube-example`) and `example: true`.
- `GET /api/drafts` — every draft carries the same `page`, `source`,
  `example` fields.
- `GET /api/dashboard` — returns `perPage`, an object keyed by page:
  `{ "@financewala": { page, picks, picked, drafts, waiting, approved,
  posted, rejected }, ... }`. A page appears once it has a pick or a draft.

Filtering is therefore client-side, in `public/app.js` (+ one
`<select>` each in `public/index.html`). Nothing else needs to change.

## Patch 1 — Picks view: page filter dropdown

In `public/index.html`, in the Picks card (`#view-picks`), after the
`cta-row` div that holds `#run-btn-picks`, add:

```html
<label class="muted small">Page:
  <select id="picks-page-filter" aria-label="Filter picks by page">
    <option value="all">All pages</option>
  </select>
</label>
```

In `public/app.js`, near the top-level state (`let currentView =
"dashboard";`), add:

```js
let picksPageFilter = "all";
let draftsPageFilter = "all";
```

In `public/app.js`, in `loadPicks()`, replace the render with a
filtered one — the dropdown options are rebuilt from the loaded picks
on every load, so new pages appear without a reload:

```js
async function loadPicks() {
  const picksRes = await api("/api/picks");
  const allPicks = picksRes.picks ?? [];
  const pages = [...new Set(allPicks.map((p) => p.page))].sort();
  const filter = $("picks-page-filter");
  filter.innerHTML =
    `<option value="all">All pages</option>` +
    pages.map((pg) => `<option value="${esc(pg)}"${picksPageFilter === pg ? " selected" : ""}>${esc(pg)}</option>`).join("");
  filter.onchange = () => { picksPageFilter = filter.value; loadPicks(); };
  const picks = picksPageFilter === "all" ? allPicks : allPicks.filter((p) => p.page === picksPageFilter);
  $("picks").innerHTML = picks.length
    ? picks.map((p) => `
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
}
```

(The pick card HTML is unchanged — only the list it renders over is
filtered.)

## Patch 2 — Drafts view: page filter dropdown

In `public/index.html`, in the Drafts card (`#view-drafts`), after the
`cta-row` div that holds `#autopilot-btn-drafts` /
`#approve-next-btn-drafts`, add:

```html
<label class="muted small">Page:
  <select id="drafts-page-filter" aria-label="Filter drafts by page">
    <option value="all">All pages</option>
  </select>
</label>
```

In `public/app.js`, in `loadDrafts()`, after the
`const [status, draftsRes] = await Promise.all(...)` line, add the
filter setup and use the filtered list for rendering:

```js
  const allDrafts = draftsRes.drafts ?? [];
  const pages = [...new Set(allDrafts.map((d) => d.page))].sort();
  const filter = $("drafts-page-filter");
  filter.innerHTML =
    `<option value="all">All pages</option>` +
    pages.map((pg) => `<option value="${esc(pg)}"${draftsPageFilter === pg ? " selected" : ""}>${esc(pg)}</option>`).join("");
  filter.onchange = () => { draftsPageFilter = filter.value; loadDrafts(); };
  const drafts = draftsPageFilter === "all" ? allDrafts : allDrafts.filter((d) => d.page === draftsPageFilter);
```

Then replace the two uses of `draftsRes.drafts` in that function with
`drafts` (the `$("drafts").innerHTML = drafts.length ? ...` line and
its empty-state fallback). The draft card HTML and all
`data-approve` / `data-post-now` / `data-reject` / `data-regenerate` /
`data-render` handlers are unchanged.

## Patch 3 — Dashboard: per-page counts display

In `public/app.js`, in `loadDashboard()`, after the summary `<p>` that
ends with `autopilot <strong>…</strong></p>` and before the
`<p class="muted">Muse: …</p>` line, insert:

```js
    <h3>Per page</h3>
    <ul>${Object.values(d.perPage ?? {}).map((pg) => `<li><strong>${esc(pg.page)}</strong> — ${pg.picked} picked of ${pg.picks} ideas · ${pg.drafts} draft${pg.drafts === 1 ? "" : "s"} (${pg.waiting} waiting, ${pg.approved} approved, ${pg.posted} posted, ${pg.rejected} rejected)</li>`).join("") || `<li class="muted">No picks yet.</li>`}</ul>
```

No `index.html` change is needed for the Dashboard — `loadDashboard()`
already renders into `#dashboard`.

## How to verify after applying

1. `node --test test/*.test.js` — no test change; the patch is UI-only.
2. Start the server, run today's picks, open the Picks view: the
   dropdown lists every page that has a pick (`@financewala`,
   `@moneymind`, `@wealthwisdom`, …); choosing one shows only that
   page's picks. Same on Drafts.
3. Dashboard shows one "Per page" line per page with its picked /
   drafts / waiting / approved / posted / rejected counts, matching
   `GET /api/dashboard`'s `perPage` object.
