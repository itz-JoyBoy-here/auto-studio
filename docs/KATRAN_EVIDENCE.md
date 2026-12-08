# Katran evidence — what was actually observed

Source: https://katran.solodac.com/ — read 2026-12-08. All quotes below are
from that page's public landing copy. Katran is a paid, invite-only tool;
no account, no login and no internal code was accessed.

## Observed

1. **Daily niche scan + outlier picks.** "Every day Katran reads the pages
   in your niche and picks the reels doing far better than usual. It copies
   the topic and the shape, never the footage, and makes it in your style."
2. **Score = views ÷ usual views.** "The number is how many times its usual
   views a reel got on the page that posted it." Example picks shown:
   5.2x, 4.4x, 3.8x = Picked; 1.1x = Skipped ("Doing normally, skipped").
   The examples are labelled "Example ideas, not real pages."
3. **Three example pages.** "Sample reels for three example pages. Katran
   makes yours from what works in your niche." The sample draft shown is
   finance: "4.4x the usual views for finance pages this week". The other
   two example pages are not named in the fetched copy — no tech or
   fitness section is claimed from this page.
4. **One page = one niche (SoloDac's own pages).** solodac.com/work lists
   the agency's own pages, each a single niche with its own style and
   schedule: Successful Arcs (business stories), Archive of CEOs
   (leadership), Lucre (Indian founders), Krefion (business/money),
   Indian Pragati (Indian news), Bourse India (Indian politics).
   "Each page has its own fonts, colours and caption style, so people
   know the post before they see the name." "Every page posts on a
   fixed schedule."
5. **Login route.** "Connect Instagram and YouTube. Sign in with Facebook
   and pick your Instagram professional account. It has to be linked to
   a Facebook Page. Add your YouTube channel with Google to post Shorts
   too." One Instagram account + one YouTube channel per Katran account.
3. **Drafts + ask-first.** "Start in ask-first mode: every reel waits in
   Drafts for your OK. After 10 approvals in a row, switch on autopilot."
4. **Pipeline times (example day).** 06:00 pick ideas → 06:40 draft ready
   → you approve, or autopilot does → 19:30 it goes live on Instagram
   Reels and YouTube Shorts together.
5. **Posting rhythm.** Two posting times a day, every day (example: 13:00
   and 19:30). "You only step in when you want to."
6. **Originality rule.** "Your footage stays original. Topics and shapes
   are borrowed; videos are made fresh." Captions burned in, word-timed,
   sized for 9:16.

## Not verified / deliberately not copied

- The exact pick threshold (3.0x is our choice from the examples, not a
  Katran-stated number). Katran never publishes its threshold.
- How Katran reads niche pages (API, scraping, or manual) — not observable
  from the landing page, so v1 uses a fixture collector with example data.
- **Brains** — "Brains" appeared only as reel evidence on Katran's side,
  not as website-confirmed copy. Our `src/brain.js` is an independent,
  data-driven implementation of the described idea (a style profile per
  page + shared brand guidelines), not a copy of any Katran internals.
- **Niche switching and channel mapping** — Katran does not publicly say
  how one account switches niches, how a pick is mapped to a channel,
  or how one installation runs many pages/channels (the reel claims
  multi-page; the counts differ between reels, 5 vs 8). Our niche
  model (`src/niches.js`) is OUR design on the public model above —
  one page = one niche, one niche = one Instagram account + one
  YouTube channel, the reel goes to its niche's channels — and it is
  labelled as such in the code, the UI and `docs/FEATURES.md`.
- Any Katran code, API, or internal behaviour — none was accessed. This
  project is an independent implementation of the *described* behaviour.
