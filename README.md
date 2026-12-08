# picks-studio

**Daily Picks for Reels & Shorts, on autopilot — with you in control.**

Every day, picks-studio reads the pages in your niche and picks the reels
doing far better than usual. It copies the **topic and the shape, never the
footage**, and drafts the reel in your style. Every draft waits for your OK
first. After 10 approvals in a row, you can switch on autopilot.

Inspired by how [Katran](https://katran.solodac.com/) picks ideas — see
`docs/KATRAN_EVIDENCE.md` for exactly what was observed and what is still
unverified.

## Quickstart

```bash
npm install   # no dependencies yet — safe to skip
npm start     # serves http://localhost:3000
npm run make  # or run the full daily flow from the terminal (Muse make)
npm run render -- <draft-id>  # burn a draft's captions into a real 1080x1920 MP4 (needs system ffmpeg; demo background, not real footage)
```

Then open <http://localhost:3000>. Full guide: [`docs/LOCAL_SETUP.md`](docs/LOCAL_SETUP.md).

## Features built

Katran's first 5 features, adapted honestly to this codebase (no real
collector/posting yet — but captions really are burned into video now,
see feature 4):

1. **Approval gate / Ask-first mode** — every draft waits for your OK.
2. **Autopilot** — unlocks after 10 approvals in a row; approves the next draft
   at each posting time; pausable/off any time.
3. **Brains** — per-page style profiles + a shared designer brain.
4. **Caption rendering** — `npm run render -- <draft-id>` burns a draft's
   word-timed captions into a real 1080x1920 MP4 (system ffmpeg, no new
   dependencies). Honest limit: the background is a generated demo
   gradient, not real footage — replace it before publishing.
5. **Muse make** — `npm run make` runs the full daily flow from the terminal.

Evidence, how each works here, verification, and what's left:
[`docs/FEATURES.md`](docs/FEATURES.md).

## How it works

| Step | What happens |
|---|---|
| 1. Collect | A collector reads recent reels from the pages in your niche. v1 ships a fixture collector with example data — swap in a real one later. |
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
  config.js        # settings only (threshold, picks/day, posting times)
  scoring.js       # pure functions: median, score, pick — no I/O
  store.js         # JSON-file state (picks, drafts, approval streak)
  collectors/      # one module per source; register it in index.js
    index.js       # collector registry — add a source here, nowhere else
    fixture.js     # example data collector (v1 default)
  picks.js         # the daily run: collect → score → pick → draft
  brain.js         # per-page style profiles + shared designer brain (data/brains.json)
  captions.js      # word-timed caption plan for a draft script (9:16, .srt-style)
  render.js        # burn a draft's caption plan into a real 1080x1920 MP4 (system ffmpeg; demo gradient background, NOT real footage)
  autopilot.js     # approval streak + autopilot gate — pure logic
  make.js          # `npm run make`: the full daily flow from the terminal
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
| `GET` | `/api/picks` | today's picks (picked + skipped, with scores) |
| `POST` | `/api/picks/run` | run today's pick (fixture data in v1) |
| `GET` | `/api/brains` | per-page style profiles + shared designer brain |
| `GET` | `/api/drafts` | drafts waiting for your OK |
| `POST` | `/api/drafts/:id/approve` | approve a draft for the next posting time |
| `POST` | `/api/drafts/:id/post-now` | approve a draft to post now |
| `POST` | `/api/drafts/:id/reject` | reject a draft (resets the streak, switches autopilot off) |
| `POST` | `/api/drafts/:id/render` | burn a draft's captions into a real 1080x1920 MP4 (demo background — replace with real footage) |
| `POST` | `/api/autopilot/toggle` | switch autopilot on/off (locked until 10 in a row) |
| `POST` | `/api/autopilot/approve-next` | autopilot approves the next waiting draft for the next posting time |

## Muse make

`npm run make` runs the whole daily flow from the terminal — pick ideas,
write scripts in each page's style, attach the caption plan, send to
Drafts — and prints a run summary:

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

## Brains

`src/brain.js` keeps one style profile per page (tone, formats, hooks
that worked — seeded from the fixture pages) and one central designer
brain (shared brand guidelines, formats, competitor notes). Drafts are
written in the page's style inside those guidelines; edit
`data/brains.json` to teach a page a new style. Note: "Brains" was
reel-only evidence on Katran's side, not website-confirmed — see
`docs/KATRAN_EVIDENCE.md`.

## What this is not

- It does **not** copy footage, download other creators' videos, or re-upload
  anything. Picks are topics + shapes; drafts are made fresh.
- It does **not** post anything without approval. Autopilot is off by
  default and locked until 10 approvals in a row.
- It does **not** use real footage. `npm run render` burns a draft's real
  captions into a real 1080x1920 MP4 — but the picture behind them is a
  generated demo gradient, labelled as such everywhere. Replace it with
  real footage before publishing anything rendered here.
- v1 ships with **example data only** (labelled as such in the UI). No real
  Instagram/YouTube connection yet — that is a future collector.

## License

MIT — see [LICENSE](LICENSE).
