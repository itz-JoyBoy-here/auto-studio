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
```

Then open <http://localhost:3000>. Full guide: [`docs/LOCAL_SETUP.md`](docs/LOCAL_SETUP.md).

## How it works

| Step | What happens |
|---|---|
| 1. Collect | A collector reads recent reels from the pages in your niche. v1 ships a fixture collector with example data — swap in a real one later. |
| 2. Score | Each reel is scored as `views / usual views` for its own page. Usual views = median of that page's recent reels. |
| 3. Pick | Reels at or above the threshold (default **3.0x**) are picked, top 3 per day. Below threshold = skipped, and shown as skipped. |
| 4. Draft | Each pick becomes a draft: topic, shape (Explainer / List / Story), duration, hook for the first 6 seconds. |
| 5. Approve | Ask-first: every draft waits in **Drafts** for your OK. Approve or reject. |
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
  autopilot.js     # approval streak + autopilot gate — pure logic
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
| `GET` | `/api/drafts` | drafts waiting for your OK |
| `POST` | `/api/drafts/:id/approve` | approve a draft |
| `POST` | `/api/drafts/:id/reject` | reject a draft |
| `POST` | `/api/autopilot/toggle` | switch autopilot on/off (locked until 10 in a row) |

## What this is not

- It does **not** copy footage, download other creators' videos, or re-upload
  anything. Picks are topics + shapes; drafts are made fresh.
- It does **not** post anything without approval. Autopilot is off by
  default and locked until 10 approvals in a row.
- v1 ships with **example data only** (labelled as such in the UI). No real
  Instagram/YouTube connection yet — that is a future collector.

## License

MIT — see [LICENSE](LICENSE).
