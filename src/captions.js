// Caption plan — the honest analogue of burned-in captions.
// The plan itself is word-timed (hook + lines + .srt-style track,
// sized for 9:16) and src/render.js burns it into a real MP4 — but
// onto a generated demo background, not real footage, because this
// project has no source video. The plan's note says exactly that.
//
// Pure and deterministic: the script's words are spread evenly across
// the reel's duration, grouped into short lines (max 5 words) so each
// line fits a 9:16 frame. Same script + same duration = same plan.
//
// Hook guarantee (OUR guideline, from the designer brain — "Hook in
// the first 6 seconds" — not a Katran website quote; the word "hook"
// appears 0 times on Katran's homepage, see docs/KATRAN_EVIDENCE.md):
// when the script opens with its hook, the plan times the hook's
// words to land inside the first 6 seconds, and hookInFirstSeconds
// verifies it. The draft flow (src/picks.js, src/draft-repair.js)
// builds plans through ensureHookFirstPlan, so every draft's
// captions open with the hook inside the first 6 seconds.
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

// Our hook window, in seconds — the designer brain's guideline.
export const HOOK_WINDOW_S = 6;

// One word, normalised for comparison: lower-cased, punctuation
// stripped, so "didn't" and "didnt" still match across the script
// and the hook as stored.
function normWord(word) {
  return word.toLowerCase().replace(/[^a-z0-9%]/g, "");
}

function normWords(text) {
  return String(text ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .map(normWord)
    .filter(Boolean);
}

// Does the caption plan put the hook inside the first `seconds`
// seconds? True when every word of the hook appears, in order, in
// the caption lines that start before `seconds`. A plan with no
// hook, or a hook whose words never appear in the early lines,
// fails — a script written without the hook cannot pass.
export function hookInFirstSeconds(plan, hook, seconds = HOOK_WINDOW_S) {
  const hookWords = normWords(hook);
  if (!hookWords.length) return false;
  const lines = Array.isArray(plan?.lines) ? plan.lines : [];
  const earlyWords = lines
    .filter((l) => typeof l.start === "number" && l.start < seconds)
    .flatMap((l) => normWords(l.text));
  // The hook words must appear as one contiguous run inside the
  // early lines' words.
  outer: for (let i = 0; i + hookWords.length <= earlyWords.length; i++) {
    for (let j = 0; j < hookWords.length; j++) {
      if (earlyWords[i + j] !== hookWords[j]) continue outer;
    }
    return true;
  }
  return false;
}

export function buildCaptionPlan(script, durationS) {
  const duration = Math.max(1, Number(durationS) || 30);
  const text = typeof script === "string" ? script : script?.text ?? "";
  const hook = typeof script === "string" ? "" : script?.hook ?? "";
  const words = text.split(/\s+/).filter(Boolean);
  const perWord = duration / Math.max(1, words.length);

  // How many leading words of the script are the hook? The draft
  // flow writes scripts that open with the hook (see
  // src/brain.js writeScript), so this is normally the hook's full
  // word count; 0 when the script does not open with the hook.
  const hookWords = normWords(hook);
  let hookLen = 0;
  while (
    hookLen < words.length &&
    hookLen < hookWords.length &&
    normWord(words[hookLen]) === hookWords[hookLen]
  ) {
    hookLen += 1;
  }

  // Per-word start/end times. Even spread by default; but when the
  // hook would spill past the first 6 seconds at even spread, the
  // hook's words are compressed to fit inside 6 seconds and the
  // remaining words spread over what is left. The last word still
  // ends exactly at `duration`, and the line text is unchanged —
  // only the timing moves.
  const starts = [];
  const ends = [];
  if (hookLen > 0 && hookLen < words.length && hookLen * perWord > HOOK_WINDOW_S) {
    const hookPerWord = HOOK_WINDOW_S / hookLen;
    const restPerWord = (duration - HOOK_WINDOW_S) / (words.length - hookLen);
    for (let i = 0; i < words.length; i++) {
      if (i < hookLen) {
        starts.push(i * hookPerWord);
        ends.push((i + 1) * hookPerWord);
      } else {
        starts.push(HOOK_WINDOW_S + (i - hookLen) * restPerWord);
        ends.push(HOOK_WINDOW_S + (i - hookLen + 1) * restPerWord);
      }
    }
  } else {
    for (let i = 0; i < words.length; i++) {
      starts.push(i * perWord);
      ends.push((i + 1) * perWord);
    }
  }
  // The final word ends exactly at the duration (float drift aside).
  if (ends.length) ends[ends.length - 1] = duration;

  const lines = [];
  for (let i = 0; i < words.length; i += WORDS_PER_LINE) {
    const chunk = words.slice(i, i + WORDS_PER_LINE);
    lines.push({
      start: round2(starts[i]),
      end: round2(ends[i + chunk.length - 1]),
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

// Build a caption plan that is guaranteed to open with the hook
// inside the first 6 seconds. The normal path is buildCaptionPlan
// (the script already opens with the hook, and the plan compresses
// the hook's timing when needed). The fallback covers a script that
// does not open with the hook at all: the hook is prepended to the
// timed text so the plan still starts with it — the stored script
// itself is untouched, only the caption timing gains the hook line.
export function ensureHookFirstPlan(script, durationS) {
  const text = typeof script === "string" ? script : script?.text ?? "";
  const hook = typeof script === "string" ? "" : script?.hook ?? "";
  const plan = buildCaptionPlan(script, durationS);
  if (hookInFirstSeconds(plan, hook)) return plan;
  if (!hook.trim()) return plan;
  return buildCaptionPlan({ hook, text: `${hook} ${text}`.trim() }, durationS);
}

// Build a caption plan from REAL line timings — the voiceover's
// measured line spans (src/voiceover.js), not an even spread over
// the whole video. Each line's words spread evenly INSIDE that
// line's span only, so the timing error is bounded by one line's
// length (a few seconds) instead of the video's. Lines are never
// merged across a boundary: the boundary is a real pause in the
// audio. The first line is the hook, starting at 0, so the hook
// guarantee holds by construction.
export function planFromTimedLines(lines) {
  const timed = (Array.isArray(lines) ? lines : []).filter(
    (l) => l && typeof l.text === "string" && l.text.trim() && typeof l.start === "number" && typeof l.end === "number" && l.end > l.start,
  );
  const out = [];
  for (const line of timed) {
    const words = line.text.split(/\s+/).filter(Boolean);
    const perWord = (line.end - line.start) / words.length;
    for (let i = 0; i < words.length; i += WORDS_PER_LINE) {
      const chunk = words.slice(i, i + WORDS_PER_LINE);
      out.push({
        start: round2(line.start + i * perWord),
        end: round2(line.start + (i + chunk.length) * perWord),
        text: chunk.join(" "),
      });
    }
  }
  const srt = out
    .map((l, i) => `${i + 1}\n${srtTime(l.start)} --> ${srtTime(l.end)}\n${l.text}`)
    .join("\n\n");
  return {
    hook: timed[0]?.text ?? "",
    format: "9:16",
    lines: out,
    srt,
    note: "Caption plan timed to the voiceover's measured line spans (src/voiceover.js) — line timings are real audio, word timings inside a line are an even spread.",
  };
}
