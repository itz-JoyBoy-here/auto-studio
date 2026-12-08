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

**Not built yet:** a real scheduler — there is no background job that fires at
posting times. Autopilot approval happens when the make command runs, the API
is called, or the UI button is pressed.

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

**How it works in auto-studio — honest analogue, NOT burned-in captions.** This
project renders no video, so nothing here burns captions into anything.
`src/captions.js` — pure, deterministic `buildCaptionPlan(script, durationS)`:
hook text + word-timed caption lines (≤5 words per line, starting at 0, last line
ending exactly at the reel duration) + an `.srt`-style track, labelled `9:16`.
Every plan carries the note "Caption plan only — no video is rendered and no
captions are burned in." Drafts carry `captions`; the UI shows the plan in a
`<details>` block.

**Verified:** tests pass (timing, determinism, SRT); live check — drafts have
7–9 caption lines, last line end == duration (34s / 28s / 41s), `.srt` present.

**Not built yet:** real video rendering with burned-in captions. That needs a
renderer (e.g. FFmpeg) and is not in this project.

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

**Not built yet:** "Rendered 3 reels" — this project renders no video, so the
make output honestly omits that line.

## Verification summary (2026-12-08, before commit)

- `npm test`: **13 pass, 0 fail** (4 original scoring/autopilot tests + 9 new
  feature tests in `test/features.test.js`).
- `npm run make` fresh: 3 drafts created with scripts + caption plans.
- Server (port 3101) curl checks: `/api/status` (streak 0/10, locked,
  `nextPostingTime: "13:00"`), `/api/brains` (4 guidelines, 2 pages),
  `/api/drafts` (3 waiting, scripts 184–237 chars, caption last-end == duration,
  SRT present), approve → streak 1, `approve-next` while off → refused.
- Autopilot unlock verified on a scratch copy (port 4000): toggle at 9 → 403,
  at 10 → 200; `approve-next` approved the oldest draft for 13:00, streak 11;
  reject → streak 0, autopilot off.
- State left clean: fresh `npm run make` — 3 waiting drafts, streak 0,
  autopilot off.
- No "Claude" wording in `src/ public/ README.md docs/ package.json test/`
  (grep, 2026-12-08).

## What's left (remaining A–Z features, not in this batch)

- **Cross-posting to Instagram + YouTube together** — no posting integration.
- **Real collectors** — only the fixture collector with example data; no real
  niche-page reading.
- **Real posting / scheduler** — no scheduler; autopilot approval is an explicit
  step only.
- **Real video rendering** — no renderer; caption plans only, no burned-in
  captions.
- **Dashboard with metrics** — no analytics; only the picks/drafts views.
- **Paid tool / waitlist** — not applicable to this open project.
- **Data deletion / Connections page / least-access permissions** — no accounts
  are connected, so no token/permission handling exists.
- **Posted page** — drafts exist, but there is no posted history (nothing posts).
- **Quality controller** — reel-only claim; not built.
- **Exact pick threshold** — Katran never states one; this project uses 3.0x
  (its own design choice from Katran's examples: 3.8x–5.2x picked, 1.1x skipped).
