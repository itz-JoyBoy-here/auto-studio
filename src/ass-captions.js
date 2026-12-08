// Word-timed ASS captions — the burn-in file the render step
// uses. Mechanism adapted from NeonClipping's captions.py
// (checked 2026-12-08, see docs/NEON_EVIDENCE.md): words are
// grouped 2–4 at a time, breaking after punctuation or a pause and
// never mid-phrase; each word gets its own event slice so the word
// being spoken can light up in the active colour; a quiet part
// ends the line instead of hanging it on screen; pop-in words
// scale up with an ASS \t transform. The code here is original —
// written for this project's caption plan shape (lines of
// {start, end, text}) and its style model (src/caption-styles.js).
//
// ACCURACY, stated plainly: our word timings are ESTIMATED. The
// caption plan spreads the script's words evenly across the reel
// (src/captions.js), so splitting a line's words evenly across the
// line's span reproduces the plan's timing exactly — but the plan
// itself is a script, not a transcription of audio. For real
// footage, accurate word timings come from the source: YouTube's
// own word-timed captions (what Neon uses first) or a Whisper
// model with word_timestamps (Neon's fallback). Neither exists in
// this project yet — the demo background has no audio to transcribe.

import { assColor } from "./caption-styles.js";

// ASS timestamp: H:MM:SS.cc (centiseconds, two digits).
export function assTime(seconds) {
  const cs = Math.max(0, Math.round(Number(seconds) * 100));
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  const c = cs % 100;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(c).padStart(2, "0")}`;
}

// ASS override safety: a word containing {, } or \ would break out
// of the text and inject a style override. Same rule as Neon's safe().
export function escapeAssText(text) {
  return String(text ?? "").replace(/\\/g, "/").replace(/{/g, "(").replace(/}/g, ")").replace(/\n/g, " ");
}

export function applyCase(text, style) {
  if (style?.case === "upper") return String(text).toUpperCase();
  if (style?.case === "lower") return String(text).toLowerCase();
  return String(text);
}

// The caption plan's lines carry {start, end, text} with up to 5
// words; word timings are estimated by splitting the line's span
// evenly across its words (see the header note).
export function wordsOfPlan(plan) {
  const words = [];
  for (const line of plan?.lines ?? []) {
    const parts = String(line.text ?? "").split(/\s+/).filter(Boolean);
    if (!parts.length) continue;
    const start = Number(line.start) || 0;
    const end = Number(line.end) || start;
    const per = (end - start) / parts.length;
    parts.forEach((text, i) => {
      words.push({ text, start: start + i * per, end: start + (i + 1) * per });
    });
  }
  return words;
}

// Group words the way a viewer reads them: break after punctuation
// or a pause (gap > 0.45s), never past maxWords, never past
// maxChars (scaled to the font size — a bigger font fits fewer
// characters on a 1080-wide frame). A lone trailing word reads
// badly, so it merges into the previous group when that stays
// within maxWords; a 4+1 split rebalances to 3+2.
export function groupWords(words, { maxWords = 4, maxChars = 24 } = {}) {
  const groups = [];
  let cur = [];
  const gap = 0.45;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    cur.push(w);
    const nxt = words[i + 1] ?? null;
    const text = String(w.text).trimEnd();
    const chars = cur.reduce((n, x) => n + String(x.text).length + 1, 0);
    const stop =
      nxt === null ||
      cur.length >= maxWords ||
      (cur.length >= 2 && (/[.?!,:;।…]$/.test(text) || nxt.start - w.end > gap)) ||
      (cur.length >= 2 && chars + String(nxt.text).length > maxChars);
    if (stop) {
      groups.push(cur);
      cur = [];
    }
  }
  if (groups.length > 1 && groups.at(-1).length === 1 && groups.at(-2).length < maxWords) {
    const lone = groups.pop();
    groups.at(-1).push(...lone);
  } else if (maxWords > 1 && groups.length > 1 && groups.at(-1).length === 1 && groups.at(-2).length >= maxWords) {
    groups.at(-1).unshift(groups.at(-2).pop());
  }
  return groups;
}

// Vertical anchor for a position: \an8 (top-centre) plus an
// explicit y, so the text block starts at a known height.
const POSITION_Y = { bottom: 1450, middle: 900, top: 300 };

function styleHeader(style) {
  const alignment = { bottom: 2, middle: 5, top: 8 }[style.position] ?? 2;
  const marginV = style.position === "middle" ? 0 : 30;
  const borderStyle = style.background === "box" ? 3 : 1;
  const backColour = style.background === "box" ? "&H80000000&" : "&H00000000&";
  const main = [
    "Style: Main",
    style.font,
    style.size,
    assColor(style.textColor),
    assColor(style.activeColor),
    assColor(style.outlineColor),
    backColour,
    "-1,0,0,0,100,100,0,0",
    borderStyle,
    style.border,
    style.shadow,
    alignment,
    `50,50,${marginV},1`,
  ].join(",");
  return [
    "[Script Info]",
    "ScriptType: v4.00+",
    "PlayResX: 1080",
    "PlayResY: 1920",
    "WrapStyle: 2",
    "[V4+ Styles]",
    "Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding",
    main,
    "[Events]",
    "Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text",
  ];
}

// One Dialogue event. `pos` carries the \pos + \fs + outline
// overrides shared by every event in the group.
function dialogue(start, end, text) {
  return `Dialogue: 1,${assTime(start)},${assTime(end)},Main,,0,0,0,,${text}`;
}

// Build the full .ass text for a caption plan + resolved style.
export function buildAss(plan, style) {
  const words = wordsOfPlan(plan);
  const maxChars = Math.max(8, Math.round((1080 - 100) / (style.size * 0.62)));
  const groups = groupWords(words, { maxWords: style.maxWords, maxChars });
  const lines = styleHeader(style);
  const y = POSITION_Y[style.position] ?? POSITION_Y.bottom;
  const rest = assColor(style.textColor);
  const active = assColor(style.activeColor);
  const outlineTag = `\\bord${style.border}\\3c${assColor(style.outlineColor)}`;
  const pos = `{\\an8\\pos(540,${y})\\fs${style.size}${outlineTag}}`;

  for (const group of groups) {
    if (!group.length) continue;
    const begin = group[0].start;
    const end = group.at(-1).end;

    // full_line: one event, the whole group in the rest colour.
    if (style.animation === "full_line") {
      const text = group.map((w) => applyCase(escapeAssText(w.text), style)).join(" ");
      lines.push(dialogue(begin, end, `${pos}{\\c${rest}\\fad(90,0)}${text}`));
      continue;
    }

    for (let n = 0; n < group.length; n++) {
      const word = group[n];
      const a = Math.max(begin, word.start);
      // The word's slice ends at the next word, but never hangs
      // more than 0.8s past the word in a quiet part.
      let b = n + 1 < group.length ? group[n + 1].start : end;
      if (n + 1 < group.length) b = Math.min(b, Math.max(word.end, a) + 0.8);
      if (b <= a) continue;

      const visible =
        style.animation === "one_by_one" ? [n] : style.animation === "pop_in" ? [...Array(n + 1).keys()] : [...Array(group.length).keys()];
      const chunks = visible.map((k) => {
        const t = applyCase(escapeAssText(group[k].text), style);
        const newest = k === n;
        if (newest && (style.pop || style.animation === "pop_in" || style.animation === "one_by_one")) {
          const pp = style.pop || 118;
          return `{\\c${active}\\fscx100\\fscy100\\t(0,110,\\fscx${pp}\\fscy${pp})\\t(110,230,\\fscx100\\fscy100)}${t}{\\fscx100\\fscy100}`;
        }
        return `{\\c${newest ? active : rest}}${t}`;
      });
      lines.push(dialogue(a, b, `${pos}${chunks.join(" ")}`));
    }
  }
  return lines.join("\n") + "\n";
}
