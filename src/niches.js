// Niches — the missing piece the dashboard exposed.
//
// Why this exists (2026-12-08, user report): the Dashboard's per-page
// list was all finance — @financewala, @moneymind, @wealthwisdom,
// @paisaplan, @etmoneydesk, @livemintmoney, @reddit-indiainvestments,
// @reddit-personalfinance — because every example page in the seed
// data was a finance page, and the app had no niche concept at all:
// a "page" was just a page, with no topic attached and no destination
// attached. A reel could not say which niche it belonged to or which
// channel it would go to.
//
// Katran evidence (REA method — public evidence only, 2026-12-08):
//   - katran.solodac.com: "Every day Katran reads the pages in your
//     niche and picks the reels doing far better than usual." —
//     one niche per account; the visible sample is finance
//     ("4.4x the usual views for finance pages this week").
//   - Same page: "Sample reels for three example pages. Katran makes
//     yours from what works in your niche." — three example pages,
//     not named on the page; the tech/fitness sections the user saw
//     are not in the fetched copy, so they are NOT claimed here.
//   - solodac.com/work (SoloDac's own pages, the agency behind
//     Katran): six pages, each ONE niche — business stories,
//     CEOs/leadership, Indian founders, business/money, Indian news,
//     Indian politics — "Each page has its own fonts, colours and
//     caption style, so people know the post before they see the
//     name." Each posts on a fixed schedule.
//   - katran.solodac.com, "How it works": "Connect Instagram and
//     YouTube. Sign in with Facebook and pick your Instagram
//     professional account. It has to be linked to a Facebook Page.
//     Add your YouTube channel with Google to post Shorts too."
//     One Instagram account + one YouTube channel per Katran account.
//   - NOT public anywhere: how Katran switches niches inside one
//     account, how a pick is mapped to a channel, or how one
//     installation runs many pages/channels (the reel claims
//     multi-page; the counts differ between reels, 5 vs 8). So the
//     mapping below is OUR design, built on the model SoloDac shows
//     in public — one page = one niche, one niche = one set of
//     destination channels — and it is labelled as such wherever it
//     appears. It is not presented as Katran internals.
//
// The model (this module is the single place that knows it):
//   - A NICHE is a topic vertical: Finance, Tech, Fitness...
//   - A PAGE belongs to exactly one niche (page → niche map below).
//     Source pages are the public reference pages the app READS
//     (competitors in the niche — no login needed to read them).
//   - A NICHE has exactly one set of DESTINATION CHANNELS: the
//     user's own Instagram account + YouTube channel for that niche.
//     That is where a reel from this niche goes. A finance reel
//     never goes to the tech channel, and vice versa.
//   - The decision rule, written down so it is checkable: a pick's
//     niche is its source page's niche; a draft inherits its pick's
//     niche; a cross-post goes to that niche's destination channels.
//     The UI shows the niche and the destination on every pick,
//     draft and posted record ("Goes to"), so the user can always
//     see where a reel is headed before approving it.
//   - A niche with no connected destination channel still posts
//     SIMULATED (the whole app is simulated until real accounts
//     exist). A paused/disconnected channel for that niche is
//     skipped visibly, per niche — pausing Finance never blocks Tech.
//   - Adding a niche: add one entry to NICHES, map its pages below,
//     give it destination channels, add example pages to the seeds.
//     Nothing else in the app knows niche names.
//
// Destination channel names are EXAMPLE names for the user's own
// channels (labelled example in the UI) — replace them with the real
// handles when real accounts are connected. The user's real
// channels do not exist in this project yet.
import { PLATFORMS } from "./connections.js";

export const NICHES = [
  {
    id: "finance",
    label: "Finance",
    blurb: "Money, saving, investing and tax — the original niche. Source pages: finance creators, money news and finance communities.",
  },
  {
    id: "tech",
    label: "Tech",
    blurb: "Phones, AI tools and gadgets — what is new, what is worth buying, and how to use it.",
  },
  {
    id: "fitness",
    label: "Fitness",
    blurb: "Workouts, food and healthy habits — beginner-friendly, no diagnosis, no prescriptions.",
  },
  {
    id: "general",
    label: "General",
    blurb: "Fallback for a page that is not mapped to a niche yet — nothing is ever filed under a blank or 'unknown' niche.",
  },
];

// Page handle → niche. Every example page in the seeds is here; a
// page that is not listed falls back to "general" (never blank).
export const PAGE_NICHES = {
  "@financewala": "finance",
  "@moneymind": "finance",
  "@wealthwisdom": "finance",
  "@paisaplan": "finance",
  "@etmoneydesk": "finance",
  "@livemintmoney": "finance",
  "@reddit-indiainvestments": "finance",
  "@reddit-personalfinance": "finance",
  "@techbytes": "tech",
  "@gadgetguru": "tech",
  "@ai-daily": "tech",
  "@fitfuel": "fitness",
  "@gymdiaries": "fitness",
  "@reddit-fitness": "fitness",
};

export function nicheForPage(page) {
  if (!page) return "general";
  return PAGE_NICHES[page] ?? "general";
}

export function nicheLabel(id) {
  return NICHES.find((n) => n.id === id)?.label ?? "General";
}

export function nicheById(id) {
  return NICHES.find((n) => n.id === id) ?? NICHES.find((n) => n.id === "general");
}

// Destination channels for a niche — the user's OWN Instagram
// account + YouTube channel that reels from this niche go to.
// Example names (see the module header); the UI labels them example.
export const NICHE_CHANNELS = {
  finance: { instagram: "@itz.finance", youtube: "iTz Finance Shorts" },
  tech: { instagram: "@itz.tech", youtube: "iTz Tech Shorts" },
  fitness: { instagram: "@itz.fitness", youtube: "iTz Fitness Shorts" },
  general: { instagram: "@itz", youtube: "iTz Shorts" },
};

export function channelsForNiche(nicheId) {
  return NICHE_CHANNELS[nicheId] ?? NICHE_CHANNELS.general;
}

// The destination channel name for one platform in a niche — what a
// cross-post record carries, so Posted shows where a reel went.
export function channelFor(nicheId, platform) {
  if (!PLATFORMS.includes(platform)) return null;
  return channelsForNiche(nicheId)[platform] ?? null;
}

// "Goes to" line for a card: niche + both destination channels.
export function goesToText(nicheId) {
  const channels = channelsForNiche(nicheId);
  return `${nicheLabel(nicheId)} → ${channels.instagram} (Instagram) + ${channels.youtube} (YouTube)`;
}

// Pages of one niche, in the order they are registered.
export function pagesForNiche(nicheId) {
  return Object.entries(PAGE_NICHES)
    .filter(([, niche]) => niche === nicheId)
    .map(([page]) => page);
}

// Per-niche counts over state (picks, drafts, posted records), for
// GET /api/niches and the Dashboard's per-niche summary. Picks and
// drafts without a niche are counted under "general" — a missing
// niche is backfilled from the page by src/draft-repair.js, so this
// is a safety net, not a data source.
export function nichesSummary(state) {
  const byId = {};
  for (const niche of NICHES) {
    byId[niche.id] = {
      id: niche.id,
      label: niche.label,
      blurb: niche.blurb,
      pages: pagesForNiche(niche.id),
      channels: channelsForNiche(niche.id),
      picks: 0,
      picked: 0,
      drafts: 0,
      waiting: 0,
      approved: 0,
      posted: 0,
      rejected: 0,
    };
  }
  const entry = (nicheId) => (byId[nicheId] ??= byId.general);
  for (const p of state?.picks ?? []) {
    const e = entry(p.niche ?? nicheForPage(p.page));
    e.picks += 1;
    if (p.status === "picked") e.picked += 1;
  }
  for (const d of state?.drafts ?? []) {
    const e = entry(d.niche ?? nicheForPage(d.page));
    e.drafts += 1;
    if (d.status === "waiting") e.waiting += 1;
    else if (d.status === "approved") e.approved += 1;
    else if (d.status === "posted-now") e.posted += 1;
    else if (d.status === "rejected") e.rejected += 1;
  }
  return NICHES.map((n) => byId[n.id]);
}
