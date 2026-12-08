# picks-studio

**Daily Picks for Reels & Shorts, on autopilot — with you in control.**

Every day, picks-studio reads the pages in your niche and picks the reels
doing far better than usual. It copies the **topic and the shape, never the
footage**, and drafts the reel in your style. Every draft waits for your OK
first. After 10 approvals in a row, you can switch on autopilot.

Inspired by how [Katran](https://katran.solodac.com/) picks ideas — see
`docs/KATRAN_EVIDENCE.md` for exactly what was observed and what is still
unverified.

**Niches:** every reel belongs to one niche — Finance, Tech or Fitness
(the example niches shipped in v1). A page belongs to one niche, a niche
has one Instagram account + one YouTube channel, and a reel goes to its
niche's channels, never to another niche's. Every pick, draft and posted
record shows its niche and where it goes ("Goes to"). See the Niches view
in the app and `src/niches.js` for the model — including the honest
boundary that Katran does not publicly document how it maps picks to
channels, so this mapping is our design on SoloDac's public one-page-one-
niche model.

**Preview + caption styles + AI voiceover:** every draft card has **Preview video** —
the real rendered MP4 in a player, checkable before approving it for
a scheduled post — with a caption-style editor underneath (7 presets
like Karaoke and Neon, plus font, size, colours, position, animation
and words per caption; Muse suggests a style per niche). The render
narrates the draft with an AI voice (gTTS, Indian English) and times
the captions to the real audio, on a living generated background
(slow pan, hue drift, per-line scene bars, progress bar). The design
is adapted from [NeonClipping](https://github.com/iamajmeena/neonclipping)
— see `docs/NEON_EVIDENCE.md` for what was observed and what was not
adopted — and `docs/VIDEO_FROM_SCRIPT.md` for how a script becomes a
video. Honest limit: captions are the script (word timings estimated
by even spread), because renders use a demo gradient background, not
real footage.

## Quickstart

One command boots everything:

```bash
npm install   # no dependencies yet — safe to skip
npm start     # server + UI + scheduler at http://localhost:3000
```

Then open <http://localhost:3000>. What runs inside `npm start`:

- the server and UI (picks, drafts, brains, approvals)
- the daily pick at **06:00** (Katran's pick time) — plus an automatic
  first run on a fresh install so the UI has drafts immediately
- autopilot approvals at the posting times **13:00 / 19:30**, once
  autopilot is unlocked (10 approvals in a row) and switched on
- draft actions: approve for the next posting time, post now, reject,
  and render (background render — the server stays responsive while
  ffmpeg works, and the draft shows `renderStatus: done` when finished)

Optional standalone extras — same code, not a second copy:

```bash
npm run make  # run the full daily flow once from the terminal (Muse make)
npm run render -- <draft-id>  # burn a draft's captions into a real 1080x1920 MP4 (needs system ffmpeg; demo background, not real footage)
```

Full guide: [`docs/LOCAL_SETUP.md`](docs/LOCAL_SETUP.md).

## Features built

Katran's first 5 features, adapted honestly to this codebase (no real
collector/posting yet — but captions really are burned into video now,
see feature 4), plus the next 5:

> **Defect fixes, 2026-12-08:** a full live Chrome end-to-end test on
> the user's Windows machine found 7 defects; all are fixed and
> regression-tested in this tree — draft actions now stay available
> (Render works on approved/posted drafts too), dashboard counts and
> the approval streak derive from one consistent state (mutations are
> serialized, the scheduler tick never overwrites a newer save), page
> hygiene is repaired on boot (no more "undefined"/blank brains),
> picks show their source and legacy 6-pick state refreshes to the 19
> multi-source picks, and the Dashboard shows an honest Muse AI status
> line (`in-app` without a key, `live` only with one). Details in
> `docs/FEATURES.md` ("Defect fixes" section). If your local state is
> mutated from that test, reset it: delete `data/state.json`,
> `data/brains.json`, `data/connections.json` (NOT the whole `data/`
> dir) and restart.

1. **Approval gate / Ask-first mode** — every draft waits for your OK.
2. **Autopilot** — unlocks after 10 approvals in a row; approves the next draft
   at each posting time; pausable/off any time.
3. **Brains** — per-page style profiles + a shared designer brain.
4. **Caption rendering** — `npm run render -- <draft-id>` burns a draft's
   word-timed captions into a real 1080x1920 MP4 (system ffmpeg, no new
   dependencies). Honest limit: the background is a generated demo
   gradient, not real footage — replace it before publishing.
5. **Muse make** — `npm run make` runs the full daily flow from the terminal.
6. **Connections** — simulated Instagram / YouTube connections (no real
   OAuth — tokens are labelled simulated); pause, resume, disconnect
   (disconnect deletes the token right away).
7. **Cross-posting + Posted page** — each posted/approved draft gets a
   simulated cross-post record for Instagram Reels and YouTube Shorts
   together, with per-platform Muse copy; scheduled records go live at
   their posting time.
8. **Dashboard** — real counts from state plus the Muse insights note;
   per-reel views are example / fixture views, not real analytics
   (reel-inspired, not a Katran website fact).
9. **Data deletion** — request a confirmation code, check it, confirm to
   delete your stored data (state, brains, connections, renders).
10. **Draft lifecycle tracking** — every draft carries an append-only
    history (created, approved, posted, rejected, failed, rendered,
    autopilot-approved, cross-posted) that stops double-posting.
11. **Muse AI layer** (`src/muse-ai.js`) — the single place AI judgment
    lives: per-platform copy, dashboard insights, and the quality
    controller that blocks posting a draft that fails review (missing
    hook/script/captions, unverified banned claim). Deterministic,
    in-app logic — no live API calls, no fake "AI API".
12. **Permissions / least-access** (`src/permissions.js`, `GET
    /api/permissions`, Permissions view) — declared scopes only:
    `read:profile`, `read:posts`, `post:approved-reels`,
    `youtube:view-channel`, `youtube:upload-shorts`. Never
    `read:dm` / `send:message` / `comment` / `delete:video` — no code
    implements them (pinned by a test that scans routes and exports).
    Cross-posting enforces the post scope per connection.
13. **Originality check** — the quality review blocks an empty script
    or a script that only repeats the source title; every draft shows
    its inspiration source ID in the UI ("inspiration only, topic +
    shape borrowed, footage never copied").
14. **Learning brains** (`src/brain.js` `learnFromOutcome` /
    `applyOutcomeToBrains`) — every approve / post-now / reject is
    learned into the page brain **immediately, in the same request**
    (hook joins `hooksThatWorked`, rejected topic joins
    `rejectedTopics`, capped at 10, deduped, never learned twice).
    The Brains view shows the learned notes.
15. **Multi-source collectors** — one daily run merges four labelled
    example sources (`fixture`, `youtube-example`, `news-example`,
    `reddit-example`; `src/collectors/multi.js`, `config.collector:
    "multi"`). Every pick/draft records its `source` + `example: true`.
    Set `config.collector` to a single name to run just that source.
16. **Multi-page** — picks and drafts stay on their own page; the
    Dashboard reports per-page counts (`perPage` in `GET
    /api/dashboard`) and the Picks/Drafts views have a page-filter
    dropdown.
17. **YouTube Shorts upload settings** — every YouTube cross-post
    record carries title, description, `visibility` (default
    **unlisted**), `madeForKids: false`; editable via `PATCH
    /api/posted/:id/youtube-settings` only while the record is
    scheduled, locked (400) once simulated-posted.
18. **Support** — via [GitHub Issues](https://github.com/itz-JoyBoy-here/auto-studio/issues)
    (see Support below). No support email exists; the user's personal
    email is never published.
19. **Docker** — `Dockerfile` (Node 20 + FFmpeg in-image, non-root)
    and `docker-compose.yml` (port 3000, named volume for `data/`,
    `MODEL_API_KEY` passthrough). See "Docker" below.

Full 26-item A–Z scan (Implemented / Partial / N/A, with the proving
file or endpoint for each): [`docs/FEATURES.md`](docs/FEATURES.md).

Evidence, how each works here, verification, and what's left:
[`docs/FEATURES.md`](docs/FEATURES.md).

## How it works

| Step | What happens |
|---|---|
| 1. Collect | Collectors read recent reels from the pages in your niche. v1 ships four labelled **example** collectors (fixture Instagram pages, example YouTube Shorts topics, example money news, example finance communities) merged into one run — swap in a real one later. Every item is labelled `example: true` with its source. |
| 2. Score | Each reel is scored as `views / usual views` for its own page. Usual views = median of that page's recent reels. |
| 3. Pick | Reels at or above the threshold (default **3.0x**) are picked, top 3 per day. Below threshold = skipped, and shown as skipped. |
| 4. Draft | Each pick becomes a draft: topic, shape (Explainer / List / Story), duration, hook for the first 6 seconds — plus a script written in that page's style (see Brains) and a word-timed caption plan for 9:16. |
| 5. Approve | Ask-first: every draft waits in **Drafts** for your OK. Post it now, approve it for your next posting time, or reject it. |
| 6. Autopilot | Locked until **10 approvals in a row**. Then you may switch it on; it approves the next draft at each posting time. Pause or switch off any time. |

## Loosely coupled by design

Each piece is its own small module with one job, talking through plain
data — so a new feature plugs in without touching the others:

```
src/
  config.js        # settings only (threshold, picks/day, posting times, daily pick time, scheduler interval)
  scoring.js       # pure functions: median, score, pick — no I/O
  store.js         # JSON-file state (picks, drafts, approval streak)
  collectors/      # one module per source; register it in index.js
    index.js       # collector registry — add a source here, nowhere else
    fixture.js     # example Instagram-niche pages (data/seed-reels.json)
    youtube-example.js / news-example.js / reddit-example.js
                   # labelled example topics (data/seed-*.json), no live fetching
    multi.js       # merges config.collectors into one daily run
  picks.js         # the daily run: collect → score → pick → draft
  brain.js         # per-page style profiles + shared designer brain (data/brains.json) + learning from decisions
  permissions.js   # least-access scopes model; never-list (no DM / no comments / no deletes)
  captions.js      # word-timed caption plan for a draft script (9:16, .srt-style)
  render.js        # burn a draft's caption plan into a real 1080x1920 MP4 (system ffmpeg; demo gradient background, NOT real footage)
  autopilot.js     # approval streak + autopilot gate — pure logic
  muse-ai.js       # Muse AI layer: quality review, per-platform copy, dashboard insights (deterministic, in-app — no live API)
  ai-provider.js   # live Muse provider (Meta Model API): honest status, chat-completions call, graceful fallback to the in-app logic
  connections.js   # simulated Connections page: add/pause/resume/disconnect (disconnect deletes the token at once)
  crosspost.js     # simulated cross-posting to Instagram + YouTube Shorts; Posted records in state.posted[]
  dashboard.js     # dashboard counts from state + Muse insights (per-reel views are example/fixture, not real analytics)
  data-deletion.js # deletion request (confirmation code) / check / confirm — wipes state, brains, connections, renders
  lifecycle.js     # append-only per-draft history (created, approved, posted, …) — the audit source that stops double-posting
  scheduler.js     # in-process scheduler: daily pick at 06:00, autopilot approvals at posting times (runs only while the server runs)
  make.js          # `npm run make`: thin CLI wrapper around the shared flow
  make-flow.js     # the shared daily flow (pick → script → captions → Drafts), used by the CLI, the scheduler and first boot
  server.js        # HTTP + API only; no scoring logic lives here
public/            # the UI — talks to the server only via /api/*
test/              # node:test, no test framework needed
```

Want to add a feature? Examples:

- **New source** (e.g. a YouTube collector): add `src/collectors/youtube.js`
  exporting `collect()`, register it in `src/collectors/index.js`. Done —
  scoring, drafts and the UI don't change.
- **New destination** (e.g. post to TikTok): add a module under
  `src/destinations/` behind the same `post(draft)` shape as the others.
- **New score signal** (e.g. likes, comments): extend `src/scoring.js`
  only; the pick threshold stays one setting in `src/config.js`.

## API

| Method | Route | What it does |
|---|---|---|
| `GET` | `/api/status` | approval streak, autopilot state, posting times |
| `GET` | `/api/picks` | today's picks (picked + skipped, with scores, source + example labels) |
| `POST` | `/api/picks/run` | run today's pick (example data in v1, all four sources merged) |
| `GET` | `/api/permissions` | least-access scopes: allowed, never, per-connection grants |
| `PATCH` | `/api/posted/:id/youtube-settings` | edit a YouTube record's title/description/visibility/madeForKids — only while scheduled (400 once simulated-posted); default visibility unlisted |
| `GET` | `/api/brains` | per-page style profiles + shared designer brain |
| `GET` | `/api/drafts` | drafts waiting for your OK, each with its Muse quality verdict and lifecycle history |
| `POST` | `/api/drafts/:id/approve` | approve a draft for the next posting time (blocked if it fails the quality review) |
| `POST` | `/api/drafts/:id/post-now` | approve a draft to post now (blocked if it fails the quality review; creates simulated cross-posts) |
| `POST` | `/api/drafts/:id/reject` | reject a draft (resets the streak, switches autopilot off) |
| `GET` | `/api/drafts/:id/history` | the draft's append-only lifecycle history (created, approved, posted, …) |
| `GET` | `/api/connections` | simulated connections (tokens labelled simulated, never real) |
| `POST` | `/api/connections` | add a simulated connection `{platform, accountName, pageName?}` — one per platform |
| `POST` | `/api/connections/:id/pause` | pause a connection (autopilot + cross-posts skip it) |
| `POST` | `/api/connections/:id/resume` | resume a paused connection |
| `POST` | `/api/connections/:id/disconnect` | disconnect — deletes the token right away |
| `GET` | `/api/posted` | simulated cross-post records (Instagram Reels + YouTube Shorts) |
| `GET` | `/api/dashboard` | real counts from state + Muse insights; per-reel views are example/fixture, not real analytics |
| `POST` | `/api/data-deletion/request` | request data deletion — returns a confirmation code (30-day expiry) |
| `GET` | `/api/data-deletion/check?code=…` | check a deletion request's status |
| `POST` | `/api/data-deletion/confirm` | confirm with `{code}` — deletes stored data (state, brains, connections, renders) |
| `POST` | `/api/drafts/:id/render` | start a background render of a draft's captions into a real 1080x1920 MP4 — returns 202 `{status:"rendering"}` at once; the draft's `renderStatus` (`rendering`/`done`/`failed`, plus `renderMp4`/`renderSrt`) shows in `GET /api/drafts`. Demo background — replace with real footage |
| `POST` | `/api/autopilot/toggle` | switch autopilot on/off (locked until 10 in a row) |
| `GET` | `/api/ai/status` | Muse AI provider status: configured/live vs in-app, base URL, model, last check/error |
| `POST` | `/api/autopilot/approve-next` | autopilot approves the next waiting draft for the next posting time |

## AI provider (Muse)

The Muse AI layer (`src/muse-ai.js`) runs in-app by default: deterministic
editorial logic, no live API calls. The live path is wired through
`src/ai-provider.js`, which talks to Meta's **Meta Model API** (the public
API for Meta's models — docs at https://dev.meta.ai/docs/overview and
https://dev.meta.ai/docs/quickstart; branded "Meta Model API", not
"Muse API"). It uses the OpenAI-compatible endpoint
`POST {baseUrl}/v1/chat/completions` with model `muse-spark-1.3`.

Env vars (all optional except the key, which enables the live path):

| Var | What it does | Default |
|---|---|---|
| `MODEL_API_KEY` | API key from the Model API dashboard — the ONLY thing that enables live calls | unset (in-app mode) |
| `MUSE_API_BASE_URL` | Base URL override | `https://api.meta.ai/v1` |
| `MUSE_MODEL` | Model override | `muse-spark-1.3` |

`GET /api/ai/status` reports the honest status: `configured` is true
only when a non-empty `MODEL_API_KEY` is set, and `mode` is `"live"`
only then — otherwise `"in-app"`, and no live connection is claimed.
`callMuse()` refuses without a key before any network call is made.
Each AI function has an async live variant — `platformCopyLive`,
`dashboardInsightsLive`, `qualityReviewLive` — that tries the live API
first and falls back to the deterministic in-app logic on any failure,
labelling the result `source: "muse-live" | "muse-in-app"`. The
deterministic rules are the hard gate: a live "pass" never overrides a
deterministic quality "fail". The synchronous functions and all existing
callers are unchanged.

**Current status: in-app logic only — no live Muse API is connected.**
No `MODEL_API_KEY` exists for this project. To go live, get a key from
the Model API dashboard (per the docs above) and set `MODEL_API_KEY`
before starting the server; then `GET /api/ai/status` will report
`configured: true, mode: "live"`. Endpoint details come from the public
docs and are flagged "to be re-confirmed" — the base URL and model are
env-configurable so a docs change is a config change, not a code change.

## Muse make

`npm run make` runs the whole daily flow from the terminal — pick ideas,
write scripts in each page's style, attach the caption plan, send to
Drafts — and prints a run summary. It is the same flow `npm start`
runs on first boot and every day at 06:00 (see "Unified startup"
below) — one shared function (`src/make-flow.js`), not a second copy:

```
Muse make — 2026-12-08
Picked 3 ideas…
Wrote 3 scripts in your style…
Sent to your Drafts…
Next post 19:30. Autopilot is off.
```

If autopilot is on, it also approves the next waiting draft for the next
posting time. Nothing posts: drafts still wait for your OK unless
autopilot approves them.

## Unified startup — one command runs everything

`npm start` boots the server, the UI and the in-process scheduler
(`src/scheduler.js`, checked every 60s):

- **First boot:** with no picks and no drafts at all, the server runs
  the make flow once on startup ("First boot — ran Muse make: N new
  drafts") so the UI is useful immediately. With existing state it does
  nothing — the daily tick handles later runs.
- **Daily pick:** at/after **06:00** local time, once a day, never twice
  (checked against `lastRunAt` and a `scheduler.lastPickDate` record).
- **Posting times:** at **13:00 / 19:30**, if autopilot is on, the oldest
  waiting draft is approved for the next posting time. A slot counts
  only inside a 6-minute window after it (one 60s check interval + 5
  minutes grace), so a server restarted hours later does not approve a
  draft for a long-past slot; each slot is marked handled in
  `state.scheduler.handledPosts` and never handled twice.
- **Render:** `POST /api/drafts/:id/render` returns 202 immediately and
  renders in the background; the draft's `renderStatus` (`rendering` /
  `done` / `failed`, plus `renderMp4`/`renderSrt` on success) rides on
  `GET /api/drafts`. Never two renders of the same draft at once.

Honest limits: the scheduler only runs while the server runs — stop the
server and no pick or approval fires (on restart the tick runs shortly
after startup and catches up only inside the due window; a slot missed
by hours is skipped, not back-filled). Renders are still slow (~2x
realtime) and still use the demo gradient background, not real footage.
Fixture data only — no real collector or posting yet.

## Docker

```bash
docker compose up -d    # build + start on http://localhost:3000
docker compose down     # stop; the data volume is kept
docker compose down -v  # stop AND delete the stored data
```

- Image: Node 20 (Alpine) with FFmpeg installed, so renders work
  inside the container exactly as on the host; runs as the non-root
  `node` user; `npm start` is the command; port 3000 exposed.
- `data/` persists in the named volume `auto-studio-data` (state,
  brains, connections, renders). On first use the volume is seeded
  with the image's example seed files.
- Env passthrough: `MODEL_API_KEY` (optional — enables the live Muse
  provider; without it the in-app Muse logic runs), `MUSE_API_BASE_URL`,
  `MUSE_MODEL`, `PORT` (host port, default 3000).
- **Verification status (2026-12-08): the Docker files were NOT
  verified by a real build/run on this VM — no Docker binary, no
  daemon and no socket exist here, so `docker compose build/up` could
  not run.** What was verified instead: `docker-compose.yml` parses
  as valid YAML with the expected service, port mapping, volume and
  env passthrough, and the Dockerfile copies only the app + seed
  files. Treat the first real `docker compose up` as untested until
  someone runs it on a machine with Docker.

## Support

- **Bugs, questions, ideas:** [GitHub Issues](https://github.com/itz-JoyBoy-here/auto-studio/issues)
  — the project's issue tracker, in public.
- **The code:** [github.com/itz-JoyBoy-here/auto-studio](https://github.com/itz-JoyBoy-here/auto-studio)
  (MIT) — star it or send a pull request.
- There is **no support email**. The project has no mailbox, and no
  personal email is published here. Paid tool / waitlist: **N/A** —
  this is an MIT open-source project, not a paid product; there is no
  paywall and no waitlist, so none was built (see `docs/FEATURES.md`).

## Brains

`src/brain.js` keeps one style profile per page (tone, formats, hooks
that worked — seeded from the fixture pages) and one central designer
brain (shared brand guidelines, formats, competitor notes). Drafts are
written in the page's style inside those guidelines; edit
`data/brains.json` to teach a page a new style. **Learning:** every
decision you make on a draft (approve / post now / reject, by hand or
by autopilot) is learned into that page's brain immediately — the hook
joins `hooksThatWorked`, a rejected topic joins `rejectedTopics`
(capped at 10, deduped, each draft learned once) — and the learned
notes show in the Brains view. Note: "Brains" was
reel-only evidence on Katran's side, not website-confirmed — see
`docs/KATRAN_EVIDENCE.md`.

## What this is not

- It does **not** copy footage, download other creators' videos, or re-upload
  anything. Picks are topics + shapes; drafts are made fresh.
- It does **not** post anything without approval. Autopilot is off by
  default and locked until 10 approvals in a row.
- It does **not** connect real accounts or post anything real.
  Connections are simulated (no OAuth — tokens are labelled
  simulated), cross-posts are simulated records in `state.posted[]`,
  and data deletion is an in-app code flow (the email route is a
  documented process only — no mailbox exists).
- v1 ships with **example data only** (labelled as such in the UI). No real
  Instagram/YouTube connection yet — that is a future collector.

## License

MIT — see [LICENSE](LICENSE).
