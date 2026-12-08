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
- No "Claude" wording in `src/ public/ README.md docs/ package.json test/`
  (grep, 2026-12-08).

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
- **Dashboard / metrics** — **easy.** Counts straight from existing
  state: picks per day, approval streak, drafts by status, scores. No new
  data source needed; a read-only view over `data/state.json`.
- **Posted page** — **easy.** List drafts whose status is `posted-now` /
  `approved` with their scheduled times — the data already exists in
  `data/state.json`; it is a filter + view, no new behaviour.
- **Quality controller** — **medium, feasible without AI.** Rule-based
  checks on drafts before posting: hook present and in the first 6
  seconds, script length vs duration, caption lines ≤5 words, no banned
  claims, duration within the reel range. Runs in `src/picks.js` /
  `src/autopilot.js` before a draft becomes postable.
- **Data deletion / Connections + paid / waitlist** — **N/A until real
  accounts exist.** There are no connected accounts, tokens or payments
  to delete, manage or charge for, so there is nothing to build here
  yet; it becomes real work the moment the first account connects.

## What's left (remaining A–Z features, not in this batch)

- **Cross-posting to Instagram + YouTube together** — no posting integration.
- **Real collectors** — only the fixture collector with example data; no real
  niche-page reading.
- **Real posting** — no posting integration; autopilot approval is now
  fired by the in-process scheduler, but nothing is uploaded anywhere.
- **Real video footage** — the render step burns real captions onto a generated
  demo gradient; no real source footage is composited yet.
- **Dashboard with metrics** — no analytics; only the picks/drafts views.
- **Paid tool / waitlist** — not applicable to this open project.
- **Data deletion / Connections page / least-access permissions** — no accounts
  are connected, so no token/permission handling exists.
- **Posted page** — drafts exist, but there is no posted history (nothing posts).
- **Quality controller** — reel-only claim; not built.
- **Exact pick threshold** — Katran never states one; this project uses 3.0x
  (its own design choice from Katran's examples: 3.8x–5.2x picked, 1.1x skipped).
