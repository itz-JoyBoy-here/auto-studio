// Pure scoring — no I/O, no state. Easy to unit-test, easy to extend
// with new signals (likes, comments) without touching the rest of the app.
//
// A reel's score is: views / usual views for the page that posted it.
// Usual views = median of that page's recent reels. Median (not mean) so
// one viral outlier doesn't move the baseline.

export function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function usualViews(recentViews) {
  return median(recentViews);
}

export function scoreReel(reel, usual) {
  if (!usual || usual <= 0) return 0;
  return Math.round((reel.views / usual) * 10) / 10;
}

// Rank candidate reels across all pages and keep the top `limit` at or
// above `threshold`. Everything else comes back marked skipped, with its
// score — the UI shows skipped picks too, like Katran does (1.1x).
export function pickReels(pages, { threshold, limit }) {
  const scored = [];
  for (const page of pages) {
    const usual = usualViews(page.recentViews);
    for (const reel of page.reels) {
      const score = scoreReel(reel, usual);
      scored.push({
        id: `${page.handle}:${reel.id}`,
        page: page.handle,
        title: reel.title,
        format: reel.format,
        durationS: reel.durationS,
        hook: reel.hook,
        views: reel.views,
        usualViews: usual,
        score,
        status: score >= threshold ? "picked" : "skipped",
        why:
          score >= threshold
            ? `${score}x the usual views for ${page.handle}`
            : `Only ${score}x the usual views — doing normally, skipped`,
      });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  const picked = scored.filter((r) => r.status === "picked").slice(0, limit);
  const pickedIds = new Set(picked.map((r) => r.id));
  return scored.map((r) => ({
    ...r,
    status: pickedIds.has(r.id) ? "picked" : "skipped",
  }));
}
