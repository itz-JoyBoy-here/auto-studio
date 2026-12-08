# Features — Katran's first 5, built in auto-studio

How the first five features from Katran's A–Z list were understood (REA method:
public evidence first, then build) and what exists in this project. All Katran
quotes below are verbatim from public pages fetched 2026-12-08.

## 1. Approval gate / Ask-first mode (Drafts)

**Katran evidence (website-confirmed)** — homepage, "It keeps posting. You keep
control.":

> "Start in ask-first mode: every reel waits in Drafts for your OK."

Corroborated in the Drafts sample ("Ask-first mode: this reel waits for you. On
autopilot it posts at your posting time.") and the FAQ ("Until you switch it on,
every reel waits in Drafts for your OK").

**How it works in auto-studio:** every pick becomes a draft in `waiting` state
(`src/picks.js`). Nothing is ever posted by the app — there is no posting
integration at all in v1. The UI shows the three Katran outcomes as separate
actions: **Post now**, **Approve for {next posting time}**, **Reject**
(`src/autopilot.js` `applyDraftDecision`, `src/server.js`
`POST /api/drafts/:id/approve`, `POST /api/drafts/:id/post-now`,
`POST /api/drafts/:id/reject`). Approve schedules the draft for the next posting
time (13:00 / 19:30 from `src/config.js`); post-now marks it `posted-now` and
states clearly that no real posting happened.

**Verified:** `npm test` — decision-outcome tests pass; live server check —
approve → `approved` + `scheduledFor: "13:00"`, streak 1; post-now → `posted-now`,
streak 2; reject → `rejected`, streak reset to 0; re-approve → 400, unknown draft
→ 404.

**Not built yet:** real posting to Instagram/YouTube (nothing in this project
posts anywhere).

## 2. Autopilot

**Katran evidence (website-confirmed)** — homepage, "It keeps posting. You keep
control.":

> "After 10 approvals in a row, switch on autopilot and Katran approves the
> next reel at each posting time and posts it, day after day. Pause it or switch
> it off whenever you like."

FAQ: "It unlocks after you approve 10 reels in a row… you can pause or switch it
off at any time on the Connections page." The privacy policy also confirms
autopilot approves "the reel Katran approves for you at each posting time".

**How it works in auto-studio:** the gate already existed (`src/autopilot.js` —
locked until 10 approvals in a row, one rejection resets the streak to 0 and
switches autopilot off, and even unlocked it stays OFF until switched on).
Added the missing Katran behaviour as an explicit step, not a background
scheduler: `approveNextAtPostingTime()` approves the oldest waiting draft for
the next posting time (`approvedBy: "autopilot"`, streak +1). It runs from the
make command (`src/make.js`) when autopilot is on, from
`POST /api/autopilot/approve-next`, and from a UI button that only appears when
autopilot is on. Toggle: `POST /api/autopilot/toggle` (locked → 403).

**Verified:** tests pass (lock until 10, rejection resets); scratch-copy live
check — toggle at streak 9 → 403; approve → streak 10; toggle → 200, on;
`approve-next` → oldest waiting draft approved for 13:00 by autopilot, streak
11; reject → streak 0, autopilot off. `npm run make` with autopilot on printed
`Autopilot is on — approved "Why your salary feels smaller every year" for
13:00.` Live check on the real server: `approve-next` while autopilot is off →
`{"ok":false,"reason":"Autopilot is off."}`.

**Built since: the scheduler (unified startup, 2026-12-08).** The missing
trigger now exists as an in-process scheduler (`src/scheduler.js`, wired
into `src/server.js` on `npm start`): a tick every 60s runs the daily pick
at/after 06:00 (never twice a day) and, at each posting time, calls the
same `approveNextAtPostingTime()` — but only inside a 6-minute window
after the slot (one 60s check interval + 5 minutes grace), so a server
restarted hours later does not approve a draft for a long-past slot; each
slot is marked handled in `state.scheduler.handledPosts` and never handled
twice. Honest limit: it only runs while the server runs — stop the server
and nothing fires; on restart the tick runs shortly after startup and
catches up only inside the due window. See "Unified startup" in the
README and `test/scheduler.test.js` (fake-time tests for due / not-due /
no-double-fire / autopilot on-off).

**Not built yet:** real posting to Instagram/YouTube (nothing in this project
posts anywhere).

## 3. Brains (per-page brain + central designer brain)

**Katran evidence (REEL-ONLY — not on the website).** The word "brain" appears
nowhere on katran.solodac.com (zero matches on the homepage, Privacy page and
data-deletion page; no mention in the help page). The creator's Instagram reel
(https://www.instagram.com/reel/Dgm44UEPAA3, 2026-12-06, @harshilrekhi) says:

> "To solve AI forgetting context after two months, he built an internal
> 'brain' with design guidelines, competitor data, and formats."

Caveat: the fetched reel text describes a **single** internal brain. The
**per-page brain + central designer brain split is not in the reel text either**
— it is our design adaptation for this project (splitting one brain into a
per-page style memory plus a shared designer brain), not a Katran claim. Do not
present the split as Katran's feature.

**How it works in auto-studio:** `src/brain.js` — `defaultBrains()` seeded from
the fixture pages (`@financewala`: plain-spoken, rupee-first;
`@moneymind`: quick maths, direct comparisons; hooks that worked copied from the
seed reels) plus a central designer brain (4 brand guidelines, formats,
competitor notes). Persisted in `data/brains.json` (git-ignored, user data).
`getPageBrain()` falls back to the shared guidelines for unknown pages.
`writeScript()` writes a deterministic template script (hook + format-specific
beats: Explainer/List/Story) carrying `style` (page tone + guidelines). Drafts
carry `page`, `script`, `beats`, `style` (`src/picks.js`). The UI has a Brains
card and shows each draft's style tone. Served at `GET /api/brains`.

**Verified:** tests pass (seeding, fallback, script); live check — `/api/brains`
returns 4 designer guidelines and both pages; drafts carry scripts of 184–237
chars.

**Not built yet:** real learning — the brains are seeded static JSON, not a
system that learns from what goes viral. Scripts are deterministic templates
(outlines with the pick's real hook/title slotted in), not finished generated
prose.

## 4. Captions burned in (word-timed, 9:16)

**Katran evidence (website-confirmed)** — homepage, "Made on your own AI plan":

> "Captions burned in. Word-timed captions, sized for 9:16."

Also in the sample `/katran:make` output: "Rendered 3 reels, 9:16, captions —
done".

**How it works in auto-studio — captions really are burned in now, onto a
demo background.** `src/captions.js` — pure, deterministic
`buildCaptionPlan(script, durationS)`: hook text + word-timed caption lines
(≤5 words per line, starting at 0, last line ending exactly at the reel
duration) + an `.srt`-style track, labelled `9:16`. `src/render.js` (CLI:
`npm run render -- <draft-id>`, script `"render": "node src/render.js"`)
takes a draft from `data/state.json`, writes its plan to a real `.srt`
(reusing `captions.js` — no caption logic duplicated; a draft with no
stored plan gets one rebuilt from its script + duration), and shells out
to the system `ffmpeg` binary (no new npm dependencies) to produce a
1080x1920 H.264 MP4 with the captions burned in via the subtitles filter
(white Noto Sans on a dark box, bottom-centre). Every plan's note now
says the captions are burned in by the render step onto a generated demo
background, not real footage. The UI has a **Render captions** button per
draft and `POST /api/drafts/:id/render` returns the output paths.

**Honest limit — demo background, no real footage.** This project has no
source video (fixture data only), so the video track is a generated
FFmpeg lavfi gradient (1440x2560, slow crop-pan for subtle motion) — a
placeholder, not content. The captions and their timing are the draft's
real ones; the picture behind them is not. Code comments, CLI output,
API responses, the UI alert and this doc all say so. Replace the
background with real footage before publishing anything rendered here.
Rendering is slow on this VM (~75s for a 34s clip, ~2x realtime). Since
unified startup (2026-12-08) the API render is non-blocking: `POST
/api/drafts/:id/render` returns 202 `{status:"rendering"}` at once and
ffmpeg runs in the background, so the server stays responsive; the draft
carries `renderStatus` (`rendering`/`done`/`failed`, plus `renderMp4`/
`renderSrt` on success, `renderError` on failure), visible via `GET
/api/drafts`. Never two renders of the same draft at once (a second
request gets 409). The CLI (`npm run render -- <draft-id>`) still waits
and prints the paths. A failed encode deletes any
partial output and exits non-zero; a missing/unknown draft id prints
usage and exits non-zero.

**Verified:** `npm test` — 25 pass, 0 fail (incl. SRT generation, arg
validation, ffmpeg command construction, and a 3s integration render
asserting a real 1080x1920 MP4 exists). Live check — fresh `npm run
make`, then `npm run render -- draft-@financewala:salary`: ffprobe
1080x1920, duration 34.000000s, 409,467 bytes; frames inspected by eye
at 2s ("Your salary didn't shrink. Your"), 9s ("Why your salary feels
smaller") and 32s ("one thing to do today.") — all single-line, white
on black box, bottom-centre, fully readable. `POST
/api/drafts/draft-@financewala:503020/render` → 200, 28s MP4, 387,081
bytes.

**Not built yet:** real footage as the video track. That needs a real
collector / source video to composite over — see "What can be done for
each remaining item" below.

## 5. Muse make command (`muse:make`)

**Katran evidence (website-confirmed)** — homepage, "Made on your own AI plan":

> "Katran runs inside Claude Code on your laptop, on the plan you already pay
> for. One command makes the next few days of reels and sends them to your
> Drafts."
Sample output on the homepage:

```
> /katran:make
Picked 3 ideas for @yourpage          done
Wrote 3 scripts in your style         done
Rendered 3 reels, 9:16, captions      done
Sent to your Drafts on katran         done
Next post 19:30. Autopilot is on.
```

**Replacement required by the user: Muse, not Claude.** There is no Claude
wording anywhere in this project's new code, UI, docs or tests (verified by
grep). The equivalent here is `npm run make` → `src/make.js`, "Muse make": pick
ideas → write scripts in each page's style (using the brain) → attach the
caption plan → send to Drafts → print a Katran-style summary. If autopilot is
on, it also approves the next draft for the posting time (see feature 2).
Since unified startup (2026-12-08) the flow lives in `src/make-flow.js`
(`runMake`) and is shared by the CLI, the server's scheduler and the
first-boot run — one function, not three copies; `src/make.js` is a thin
wrapper that prints the summary.

**Verified:** `npm run make` (fresh state) prints:

```
Muse make — 2026-12-08
Picked 3 ideas…
Wrote 3 scripts in your style…
Sent to your Drafts…
Next post 13:00. Autopilot is off.
  - Why your salary feels smaller every year (@financewala, 5.2x, 34s)
  - The 50/30/20 rule in 30 seconds (@financewala, 4.4x, 28s)
  - The 100-rupee-a-day habit (@financewala, 3.8x, 41s)
```

**Not built yet:** "Rendered 3 reels" — `npm run make` still does not
render; rendering is a separate step (`npm run render -- <draft-id>`),
one draft at a time, because it takes ~2x realtime on this VM and the
background is a demo gradient, not footage.

## Verification summary (2026-12-08, before commit)

- `npm test`: **25 pass, 0 fail** (13 original + 9 feature tests + 12 new
  render tests in `test/render.test.js`, incl. a 3s integration render
  asserting a real 1080x1920 MP4; the suite takes ~8s).- `npm run make` fresh: 3 drafts created with scripts + caption plans.
- Server (port 3101) curl checks: `/api/status` (streak 0/10, locked,
  `nextPostingTime: "13:00"`), `/api/brains` (4 guidelines, 2 pages),
  `/api/drafts` (3 waiting, scripts 184–237 chars, caption last-end == duration,
  SRT present), approve → streak 1, `approve-next` while off → refused.
- Autopilot unlock verified on a scratch copy (port 4000): toggle at 9 → 403,
  at 10 → 200; `approve-next` approved the oldest draft for 13:00, streak 11;
  reject → streak 0, autopilot off.
- State left clean: fresh `npm run make` — 3 waiting drafts, streak 0,
  autopilot off.
- Render verified 2026-12-08 (see feature 4): `npm run render --
  draft-@financewala:salary` → 1080x1920, 34.000000s, 409,467 bytes;
  frames at 2s / 9s / 32s inspected by eye — captions readable,
  bottom-centre. `POST /api/drafts/:id/render` → 200, 28s MP4. Renders
  live in git-ignored `data/renders/`.
- No "Claude" wording anywhere except the labelled Katran evidence
  quotes in this file (grep, 2026-12-08).

## Verification summary — unified startup (2026-12-08)

- `npm test`: **40 pass, 0 fail** (25 existing + 15 new in
  `test/scheduler.test.js`, fake-time tests for pick due / not-due /
  no-double-fire, the 6-minute posting window, autopilot on/off at
  posting time, first-boot behaviour, and the shared make function).
- `npm run make` on fresh state prints the exact same Katran-style
  summary as before (3 ideas, 3 scripts, "Next post 13:00. Autopilot is
  off.").
- Fresh boot with only `npm start` (state deleted): log shows
  "First boot — ran Muse make: 3 new drafts"; `/api/drafts` → 3 waiting
  drafts. Restart with existing state: no first-boot run, drafts intact.
- Endpoint checklist on the live server: `/api/status`, `/api/brains` (4
  guidelines, 2 pages), `/api/picks` (6 picks), `/api/picks/run` (0 new
  drafts — already drafted), approve → `approved` + `scheduledFor:
  "13:00"` streak 1, post-now → `posted-now` streak 2, reject →
  `rejected` streak 0, re-approve → 400, unknown draft → 404, autopilot
  toggle locked → 403, `approve-next` while off → 400, `/` → 200.
- Async render: `POST /api/drafts/draft-@financewala:salary/render` →
  202 `{status:"rendering"}` at once; duplicate → 409; `/api/status`
  answered in 8ms during the render; draft showed `renderStatus:
  "rendering"`, then `"done"` after ~65s; ffprobe: 1080x1920,
  34.000000s, 542,991 bytes.
- State left clean: fresh `npm run make` — 3 waiting drafts, streak 0,
  autopilot off. No server left running (port 3000 free). No commit or
  push made.

## The next 5 features (2026-12-08) — Connections, cross-posting + Posted, Dashboard, data deletion, draft lifecycle + Muse AI layer

Evidence re-fetched 2026-12-08 from katran.solodac.com (homepage,
`/privacy`, `/data-deletion`, `/help/link-facebook-page`). All quotes
below are verbatim.

### 6. Connections page

**Katran evidence (website-confirmed)** — help page, "Link Instagram
to a Facebook Page", step 3:

> "Open Connections, press Continue with Facebook, and select the Page
> and the Instagram account when Facebook asks."

Homepage, "What Katran does on your account":

> "One button removes the connection and deletes your access token."

FAQ: "Press Disconnect on the Connections page, or remove Katran in
your Facebook settings. Your access token is deleted right away."

**How it works in auto-studio:** `src/connections.js` + `data/connections.json`
(git-ignored). One connection per platform (instagram, youtube), with
status connected / paused / disconnected. **SIMULATED — no real OAuth
exists in this project**, so the stored token is a labelled simulated
token (`simulated-token-…`, `tokenSimulated: true`), never a real
credential; the UI and API say so everywhere. Endpoints:
`GET /api/connections`, `POST /api/connections` (201),
`POST /api/connections/:id/pause|resume|disconnect`. Pausing a
connection pauses autopilot and cross-posts for that platform
(`postablePlatforms()` — a platform with no connection record is
postable as simulated; a paused/disconnected one is not; autopilot
refuses outright when every platform is unpostable). Disconnect deletes
the token immediately (`token: null`, `tokenDeletedAt` set); the record
is kept, showing the token is gone, so the deletion is auditable.

**Verified:** `npm test` — add / duplicate-platform refusal / pause /
resume / disconnect + immediate token deletion / persistence tests
pass; live server check — add instagram + youtube, pause instagram →
dashboard/cross-posts skip it, disconnect youtube → token null, re-add
works. `GET /api/connections` labels the list simulated.

**Not built yet:** real OAuth (Facebook/Google sign-in) — there is no
real account to connect, so no real token can exist.

### 7. Cross-posting + Posted page

**Katran evidence (website-confirmed)** — homepage, "A week on
autopilot":

> "Each reel goes to Instagram and YouTube Shorts together."

Homepage, "How it works":

> "Katran posts the reel to Instagram and, if your channel is
> connected, as a YouTube Short. Both show on your Posted page with a
> link."

**How it works in auto-studio:** `src/crosspost.js` — when a draft is
posted (post-now via API) or approved for a posting time (manual
approve, autopilot approve-next, or the scheduler at a posting time),
one cross-post record per platform is created in `state.posted[]`
(`src/store.js` `defaultState.posted`), each with its own status,
scheduled/posted time, and platform-specific copy from the Muse AI
layer (`platformCopy`). Status flow, honestly labelled: post-now →
`simulated-posted` with `postedAt` now; approve → `scheduled` with
`scheduledFor` the posting time, and the scheduler tick marks it
`simulated-posted` when that slot arrives
(`markScheduledCrossPostsPosted`); a paused/disconnected platform →
`skipped` with the reason, so the skip is visible, not silent. All
records carry `simulated: true` — nothing is really uploaded. `GET
/api/posted` lists them; the UI has a Posted section showing platform,
time, status and the per-platform copy. Creation is idempotent (same
draft + platform creates nothing twice).

**Verified:** `npm test` — post-now creates 2 simulated-posted records,
approve creates 2 scheduled records, the scheduler marks them posted
at the slot, a paused platform is skipped while the other posts,
autopilot approval creates scheduled records, all-connections-paused
refuses approval; live server check — post-now → 2 records
(simulated-posted, per-platform copy present), approve → 2 scheduled
for 13:00.

**Not built yet:** real posting to Instagram/YouTube (nothing in this
project uploads anywhere); no real Posted-page links (there is nothing
live to link to).

### 8. Dashboard

**Katran evidence (REEL-INSPIRED — NOT on the website).** Katran's
site does not describe a dashboard. The creator's Instagram reel
showed one (per-reel views, production counts). This feature is
labelled reel-inspired in the code, API and UI — never presented as a
website fact.

**How it works in auto-studio:** `src/dashboard.js` — `GET
/api/dashboard` returns real counts from state (picks today, drafts by
status waiting/approved/posted/rejected, in production = currently
rendering, scheduled, posted, approval streak, autopilot state) and
per-reel example views from the fixture seed data, clearly labelled
`example: true` / "example / fixture views, not real analytics". Plus
the Muse insights note (`dashboardInsights`, see the Muse AI layer
below), computed from the same numbers. The UI has a Dashboard section
with the counts, the Muse note, and the per-reel example views.

**Verified:** `npm test` — dashboard counts from a known state
(3 picks, 3 skipped, drafts by status, 2 simulated cross-posts live,
top example views 52,000); live server check — fresh boot dashboard
shows 3 picks today, 3 waiting, streak 0/10, autopilot off, insights
naming the 5.2x top pick.

**Not built yet:** real analytics — there are no real views, likes or
followers to report; the views shown are the fixture's example numbers.

### 9. Data deletion

**Katran evidence (website-confirmed)** — privacy policy, "How to
delete your data":

> "In Katran: open Connections and press Disconnect. This deletes your
> access token right away."
>
> "On Facebook: go to Settings and privacy, then Settings, then Apps
> and websites, remove Katran and choose to delete your data. Meta
> tells us and we delete your Instagram data and token. You get a
> confirmation code you can check on our data deletion page."
>
> "By email: write to [email protected] from your account
> email and we delete everything within 30 days."

Data-deletion page:

> "In Katran: open Connections and press Disconnect. Your access token
> is deleted right away."
>
> "On Facebook: Settings and privacy, Settings, Apps and websites.
> Remove Katran and ask for your data to be deleted. You'll get a
> confirmation code that works on this page."
>
> "By email: write to [email protected] and we delete
> everything within 30 days."

(Katran's email is quoted as evidence only — this project has no
mailbox; the email route is a documented process, not a working inbox.)

**How it works in auto-studio:** `src/data-deletion.js` +
`data/deletion-requests.json` (git-ignored).
`POST /api/data-deletion/request` → a pending request with a
confirmation code (`KAT-XXXXXX`) and a 30-day expiry (Katran's window);
`GET /api/data-deletion/check?code=…` → pending / completed / expired /
not-found; `POST /api/data-deletion/confirm { code }` → deletes the
stored data (`data/state.json`, `data/brains.json`,
`data/connections.json`, `data/renders/*`) and marks the request
completed — the completed request record itself is KEPT as the record
that the deletion happened. Disconnect (feature 6) also deletes that
connection's token immediately, as Katran does. The confirm function
takes an explicit data dir so tests and scratch verification run
against a copy, never the live data. The UI has a data-deletion card
(request / check / confirm with a confirmation prompt).

**Verified:** `npm test` — request/check/confirm on scratch temp dirs
only (wipes state, brains, connections, renders; keeps the completed
record; refuses unknown and expired codes, wiping nothing); live
server check — request + check via curl (code pending, 30-day expiry);
confirm tested ONLY on a scratch copy of `data/` via a node script
(wiped the copy, kept the record), never on the live data.

**Not built yet:** the email route (no mailbox exists — documented
process only) and the Facebook-removal webhook (no Meta app exists to
receive it).

### 10. Draft lifecycle tracking

**Katran evidence (website-confirmed)** — privacy policy, "What we
collect":

> "Your drafts and what happened to each one (approved, posted, failed)
> — To show your Drafts and avoid posting twice."

**How it works in auto-studio:** `src/lifecycle.js` — every draft
carries an append-only `history[]` of `{ event, at, detail }` events:
created, approved, posted, rejected, failed, rendered,
autopilot-approved, cross-posted. Wired in at every path that changes a
draft: creation (`src/picks.js`), decisions (`src/autopilot.js`
`applyDraftDecision` + autopilot approval), cross-posting
(`src/crosspost.js`), render success/failure (`src/server.js` render
callbacks). `GET /api/drafts/:id/history` returns the timeline plus
whether the draft has posted; the UI shows a per-draft lifecycle
timeline. Double-posting is prevented twice over: the API route
rejects any non-waiting draft (400) AND any draft whose history already
shows a post (400); autopilot only ever picks waiting drafts, and
cross-post creation is idempotent per draft + platform.

**Verified:** `npm test` — history events for created → posted →
cross-posted, rejected, autopilot-approved; `hasPosted` as the audit
source; double-post rejection via the API route (re-approve → 400);
live server check — a posted draft's history shows created → posted →
cross-posted with timestamps, and a second post-now → 400.

**Not built yet:** nothing — the lifecycle record is complete for the
draft paths that exist. A "failed" post event has no live trigger yet
because there is no real posting to fail.

### Muse AI layer (src/muse-ai.js — the single place AI judgment lives)

Katran's AI runs on its own platform; this project's AI platform is Muse.
There is no wording naming Katran's AI platform in this project's new code, UI, docs or
tests except when quoting Katran's site as evidence, labelled as a
quote (verified by grep). The layer is deterministic and testable:
**no live API calls, no fake "AI API" claims.** Plainly: this is
Muse's editorial logic running in-app; a live Muse API connection is
a future step, not present.

**Live provider (added 2026-12-08, `src/ai-provider.js`).** The live
path is wired but NOT connected: it talks to Meta's **Meta Model API**
(public API for Meta's models, docs at https://dev.meta.ai/docs/overview
and https://dev.meta.ai/docs/quickstart — branded "Meta Model API", not
"Muse API") via the OpenAI-compatible `POST {baseUrl}/v1/chat/completions`
with model `muse-spark-1.3`, Bearer key from `MODEL_API_KEY`
(`MUSE_API_BASE_URL` / `MUSE_MODEL` override the base URL and model).
`GET /api/ai/status` reports the honest status — `configured` and
`mode: "live"` only when a real key is set, otherwise `mode: "in-app"`.
`callMuse()` refuses without a key before any network call. Each
function has an async live variant (`platformCopyLive`,
`dashboardInsightsLive`, `qualityReviewLive`) that tries the live API
first and falls back to the deterministic in-app logic on any failure,
labelling the result `source: "muse-live" | "muse-in-app"`; the
deterministic quality rules are the hard gate and a live "pass" never
overrides a deterministic "fail". **Current status: in-app only — no
`MODEL_API_KEY` exists for this project, so no live Muse API is
connected.** Endpoint details come from public-docs search snippets
(direct docs-page fetch was blocked) and are treated as "per public
docs, to be re-confirmed".

- `platformCopy(draft, platform)` — Muse-adapted copy per platform
  from the draft's own script/hook and the page brain's style:
  Instagram gets a caption (hook first, then title, hashtags from the
  title's own words); YouTube Shorts gets a title (≤100 chars) plus a
  description. Used by cross-posting (feature 7).
- `dashboardInsights(dashboard)` — a short Muse note on what's
  working, computed from the dashboard's real numbers (top score band,
  waiting/scheduled/posted counts, streak progress toward the
  autopilot unlock). Used by the dashboard (feature 8).
- `qualityReview(draft)` — the quality controller. Rules first: hook
  present and opening the script, script present, captions present, no
  unverified banned claim words ("million", "billion", "guaranteed",
  "risk-free"). Plus Muse editorial judgment: hook strength (number /
  question / direct address = strong) and a one-line verdict — `pass`,
  `needs-work`, or `fail`. Wired into the draft flow: every draft shows
  its verdict in `GET /api/drafts` and the UI, and posting a draft
  that fails is BLOCKED with the reasons shown — post-now AND
  autopilot approval both respect it, with no `force` override.

**The duration-rule decision.** The 45–60s window is checked, but a
duration outside it is a `needs-work` WARNING, not a hard block. Why:
the fixture source clips are 28–41s and nothing in this project can
lengthen a source clip — a hard block would make every first-boot
draft unpostable and the app unusable. The hard blocks are the things
that make a reel wrong, not short: missing hook, missing script,
missing captions, unverified banned claim. This is stated in
`src/muse-ai.js`, in this doc, and pinned by tests (a 34s complete
draft is `needs-work`, never blocked; a 50s one is `pass`).

**Verified:** `npm test` — 28 new tests in `test/muse-ai.test.js`,
`test/connections.test.js`, `test/crosspost-dashboard.test.js`,
`test/data-deletion.test.js` (68 pass total, 0 fail); live server
check — a draft with "million" in its script is blocked from post-now
(400 + reasons) and skipped by autopilot in favour of the next passing
draft; fresh-boot drafts show `needs-work` (duration warning) and
remain postable.

## Verification summary — next 5 features (2026-12-08)

- `npm test`: **68 pass, 0 fail** (40 existing + 28 new).
- Fresh boot with only `npm start`: first-boot make → 3 drafts.
- Endpoint checklist on the live server: `/api/dashboard` (3 picks,
  3 waiting, streak 0/10, insights naming the 5.2x top pick),
  `/api/connections` (add instagram + youtube, pause, resume,
  disconnect → token null), `/api/posted` (post-now → 2
  simulated-posted records with per-platform Muse copy; approve → 2
  scheduled for 13:00), `/api/drafts/:id/history` (created → posted →
  cross-posted), quality verdicts in `GET /api/drafts`
  (needs-work on fresh drafts, fail + 400 on a "million" draft),
  `/api/data-deletion/request` + `/api/data-deletion/check` (pending,
  30-day expiry; confirm tested on a scratch copy only), `/` → 200
  with the new Dashboard / Connections / Posted / Data deletion
  sections.
- No wording naming Katran's AI platform in new code/docs (grep; only
  labelled Katran evidence quotes in `docs/FEATURES.md` mention it).
  Every simulated item is labelled simulated/example in UI + API + docs.
- State left clean: fresh `npm run make` — 3 waiting drafts, streak 0,
  autopilot off. No server left running (port 3000 free). No commit or
  push made.

## What can be done for each remaining item

For every A–Z feature still not built: what it needs, and whether it is
easy / medium / needs-the-user.

- **Real collectors** (Instagram/YouTube niche-page reading) — **needs-the-user
  (medium–hard).** Needs real account access: which Instagram/YouTube
  accounts to read, and an approved connection (API keys/OAuth) for each.
  Then a new module under `src/collectors/` behind the same `collect()`
  shape as the fixture collector; scoring, drafts and the UI don't change.
- **Real posting** (Instagram + YouTube together) — **needs-the-user
  (medium).** Needs connected posting accounts plus the approval flow that
  already exists (drafts wait; autopilot only after 10 approvals). A new
  module under `src/destinations/` behind a `post(draft)` shape; the
  "Post now" / "Approve" outcomes already map onto it. No posting until
  accounts are connected.
- **Real scheduler** (fire at posting times) — **done 2026-12-08 (unified
  startup).** In-process timer in the server (`src/scheduler.js`) calls
  the existing `approveNextAtPostingTime()` at 13:00/19:30 and the shared
  make flow at 06:00. No new dependency. Honest limit: it only runs
  while the server runs.
- **Dashboard / metrics** — **done 2026-12-08 (reel-inspired).**
  Read-only counts from existing state (`src/dashboard.js`,
  `GET /api/dashboard`): picks per day, approval streak, drafts by
  status, scores, per-reel example views. Honest limit: the views are
  the fixture's example numbers, not real analytics.
- **Posted page** — **done 2026-12-08 (simulated).** Cross-post records
  live in `state.posted[]` (`src/crosspost.js`, `GET /api/posted`): one
  per platform per posted/approved draft, with status, scheduled/posted
  time and per-platform Muse copy. Honest limit: nothing is really
  uploaded, so there are no real links.
- **Quality controller** — **done 2026-12-08 (Muse AI layer).**
  `src/muse-ai.js` `qualityReview()`: hook present and in the first 6
  seconds, script and captions present, no unverified banned claims
  (hard blocks); duration outside 45–60s is a warning only, because
  the fixture clips are 28–41s (see the duration decision above).
  Blocks posting (manual and autopilot) with the reasons shown; no
  `force` override.
- **Data deletion / Connections + paid / waitlist** — **Connections and
  data deletion done 2026-12-08 (simulated).** Connections
  (`src/connections.js`, `GET/POST /api/connections`) with pause/resume
  and disconnect-deletes-token-immediately; data deletion
  (`src/data-deletion.js`, request/check/confirm with a confirmation
  code) wipes state, brains, connections and renders. Honest limit: no
  real OAuth and no mailbox, so tokens are simulated and the email
  route is a documented process only. Paid tool / waitlist is still
  N/A — not applicable to this open project.

## What's left (remaining A–Z features, not in this batch)

- **Cross-posting to Instagram + YouTube together** — done 2026-12-08
  as simulated records (`state.posted[]`); real posting still needs
  connected accounts.
- **Real collectors** — only the fixture collector with example data; no real
  niche-page reading.
- **Real posting** — no posting integration; cross-posts are simulated
  records and autopilot approval is fired by the in-process scheduler,
  but nothing is uploaded anywhere.
- **Real video footage** — the render step burns real captions onto a generated
  demo gradient; no real source footage is composited yet.
- **Dashboard with metrics** — done 2026-12-08 (reel-inspired); counts
  are real, per-reel views are example / fixture views, not real
  analytics.
- **Paid tool / waitlist** — not applicable to this open project.
- **Data deletion / Connections page / least-access permissions** —
  Connections and data deletion done 2026-12-08 (simulated tokens,
  immediate token deletion on disconnect, confirmation-code deletion
  flow). Least-access permissions are N/A until real accounts exist —
  there are no real permissions to scope.
- **Posted page** — done 2026-12-08 as simulated cross-post records;
  no real links, because nothing is really posted.
- **Quality controller** — done 2026-12-08 in the Muse AI layer
  (`src/muse-ai.js` `qualityReview`); duration is a warning, not a
  block — see the duration decision above.
- **Exact pick threshold** — Katran never states one; this project uses 3.0x
  (its own design choice from Katran's examples: 3.8x–5.2x picked, 1.1x skipped).

## Nav bar, restyle, Muse API + bug fixes — 2026-12-08

### Katran nav findings (honest)
Katran's landing page text contains **no nav bar at all** — no nav links,
no CTA button text, no header element were captured from
katran.solodac.com. The page is one long landing page. So there was no real
Katran nav to copy. The new nav is modelled on Katran's *sections* instead:
wordmark left, section links centre, primary action right.

### New UI — multi-view, dark, professional
- Sticky top nav bar (`<nav class="nav">`) with wordmark, links for
  Dashboard, Picks, Drafts, Posted, Brains, Connections (data deletion
  lives under Connections), active-nav state, and a "Run picks" action.
  Clicking a nav item switches views client-side (hash-routed); the page
  is no longer one long scroll.
- Dark theme: page `#0b0d10`, cards `#151a1f`, text `#f2f4f6` (~15:1),
  muted `#a9b2ba` (~8.5:1), single accent warm amber `#f5a524`
  (primary actions + active nav, ~8:1). Zero dependencies, no framework,
  no CDN.

### Muse API connection (honest status)
- A public API **does** exist: Meta's **Meta Model API** (public preview),
  docs https://dev.meta.ai/docs/overview — base `https://api.meta.ai/v1`,
  Bearer `MODEL_API_KEY`, `POST /v1/chat/completions`, model
  `muse-spark-1.3`. It is branded "Meta Model API", not "Muse API".
- `src/ai-provider.js` wires it: `getProviderStatus()` and `callMuse()`,
  env vars `MODEL_API_KEY` (required for live), `MUSE_API_BASE_URL`,
  `MUSE_MODEL`. `GET /api/ai/status` reports the real state.
- **No live connection exists for this project — no API key exists.**
  Current status is `mode: "in-app", configured: false`: the deterministic
  in-app Muse logic runs, every result labelled `muse-in-app`, and the
  live paths (`platformCopyLive`, `dashboardInsightsLive`,
  `qualityReviewLive`) are used only when a key is set and the call
  succeeds, with fallback to in-app logic. To go live, get a key from the
  Model API dashboard and set `MODEL_API_KEY` before starting the server.
- API details come from official-docs search snippets (a direct docs-page
  fetch was blocked); re-confirm on the live docs page before relying on
  them for production use.

### Bug fixes from the live Chrome test (user's Windows machine, 2026-12-08)
- **Bug 1 — Approve was a silent no-op; drafts had no script/captions.**
  Root cause: the API already returned 400 with reasons, but stale drafts
  from an older make run had no script/captions and the UI never showed
  script/caption plans nor surfaced errors. Fixed: `src/draft-repair.js`
  regenerates missing script + captions on boot (and a per-draft
  Regenerate action); the Drafts view displays each draft's script and
  caption plan; approve/post-now/reject always show visible feedback
  (toast/inline error with the exact quality-block reasons). Verified:
  fresh drafts carry script + captions; a stale state gets repaired on
  boot; approve on a good draft works.
- **Bug 2 — Render failed with a contradictory ffmpeg message.**
  The old message said ffmpeg was not found and in the same breath that
  "this VM has 8.1.2" — FFmpeg exists on the dev VM, not on the user's
  Windows machine. Fixed: the error is environment-aware — when ffmpeg is
  missing it says FFmpeg is not installed *on this machine*, gives Windows
  install steps (`winget install Gyan.FFmpeg`, plus the ffmpeg.org
  download + PATH step) and points to `docs/LOCAL_SETUP.md`, which now
  documents Windows FFmpeg setup. The VM version is mentioned only when
  actually detected there.
- Note: the user's live state was mutated by that test (one draft
  rejected, one failed render event). Nothing was wiped. Reset locally
  with a fresh state: delete `data/state.json` and restart.

### Verification — features 1–10 (2026-12-08, fresh state, `npm start` only)
`npm test`: **100 pass, 0 fail** (11 test files). Live checks via curl +
served UI; render frames inspected by eye.

| # | Feature | Result | Evidence |
|---|---------|--------|----------|
| 1 | Approval gate (Drafts) | PASS | Approve/post-now/reject work; quality-block returns reasons and the UI shows them; drafts display script + caption plan |
| 2 | Autopilot | PASS | Locked at 0/10 (toggle 403); approve-next works when unlocked; no double-fire (scheduler tests) |
| 3 | Brains | PASS | `GET /api/brains` returns 2 pages + 4 guidelines; draft scripts carry page style |
| 4 | Caption plans + render | PASS | Render via API: 1080x1920 h264, 34.000s; frames at 2s ("Your salary didn't shrink. Your") and 9s ("Why your salary feels smaller") readable, white on black box |
| 5 | Muse make | PASS | First boot: "First boot — ran Muse make: 3 new drafts"; `npm run make` prints the Katran-style summary |
| 6 | Connections | PASS | Add/pause/resume/disconnect via API; disconnect deletes the token immediately |
| 7 | Cross-posting + Posted | PASS | Post-now creates IG + YT simulated records; Posted list shows them; paused platform skipped |
| 8 | Dashboard | PASS | Real counts from state; example views labelled example; Muse insight names the 5.2x top pick |
| 9 | Data deletion | PASS | Request/check work (code `KAT-…`); confirm verified on scratch copy only — live state untouched |
| 10 | Draft lifecycle | PASS | History events recorded per draft; second post-now on a posted draft returns 400 |
| — | Nav / restyle | PASS | `/` 200, sticky `<nav>` with 6 view links, dark theme (#0b0d10 / #f2f4f6 / amber #f5a524) |
| — | Muse AI provider | PASS | `GET /api/ai/status` → `mode: "in-app", configured: false` — honest, no fake "connected" |

### Remaining honest limits
- No live Muse API connected (no key); in-app Muse logic only.
- No real OAuth, real posting, real collectors, real footage, real
  analytics — all simulated and labelled.
- Scheduler is in-process (only runs while the server runs); render is
  slow (~2x realtime) and uses the demo gradient background.
- The live Chrome check on the user's own machine is the parent agent's
  job — this verification used curl + the served UI on the dev VM, not a
  live browser.
