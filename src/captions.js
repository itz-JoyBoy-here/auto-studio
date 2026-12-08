// Caption plan — the honest analogue of burned-in captions.
// The plan itself is word-timed (hook + lines + .srt-style track,
// sized for 9:16) and src/render.js burns it into a real MP4 — but
// onto a generated demo background, not real footage, because this
// project has no source video. The plan's note says exactly that.
//
// Pure and deterministic: the script's words are spread evenly across
// the reel's duration, grouped into short lines (max 5 words) so each
// line fits a 9:16 frame. Same script + same duration = same plan.
export function round2(n) {
  return Math.round(n * 100) / 100;
}

export function srtTime(seconds) {
  const ms = Math.round(seconds * 1000);
  const h = String(Math.floor(ms / 3600000)).padStart(2, "0");
  const m = String(Math.floor((ms % 3600000) / 60000)).padStart(2, "0");
  const s = String(Math.floor((ms % 60000) / 1000)).padStart(2, "0");
  const rest = String(ms % 1000).padStart(3, "0");
  return `${h}:${m}:${s},${rest}`;
}

const WORDS_PER_LINE = 5;

export function buildCaptionPlan(script, durationS) {
  const duration = Math.max(1, Number(durationS) || 30);
  const text = typeof script === "string" ? script : script?.text ?? "";
  const hook = typeof script === "string" ? "" : script?.hook ?? "";
  const words = text.split(/\s+/).filter(Boolean);
  const perWord = duration / Math.max(1, words.length);

  const lines = [];
  for (let i = 0; i < words.length; i += WORDS_PER_LINE) {
    const chunk = words.slice(i, i + WORDS_PER_LINE);
    lines.push({
      start: round2(i * perWord),
      end: round2(Math.min(duration, (i + chunk.length) * perWord)),
      text: chunk.join(" "),
    });
  }

  const srt = lines
    .map((l, i) => `${i + 1}\n${srtTime(l.start)} --> ${srtTime(l.end)}\n${l.text}`)
    .join("\n\n");

  return {
    hook,
    format: "9:16",
    lines,
    srt,
    note: "Caption plan — burned in by the render step (src/render.js) onto a generated demo background, not real footage. Replace the background with real footage before publishing.",
  };
}
