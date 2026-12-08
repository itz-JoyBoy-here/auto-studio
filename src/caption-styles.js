// Caption styles for rendered Shorts — the NeonClipping-inspired
// part of auto-studio (see docs/NEON_EVIDENCE.md).
//
// NeonClipping (AGPL-3.0, iamajmeena/neonclipping, checked 2026-12-08)
// ships named caption styles — GTA Neon, Impact, Clean, Hormozi,
// MrBeast — as a table of (rest colour, active colour, outline /
// shadow tags, font size, pop scale), plus custom font / size /
// text / active / outline colours, words per caption and saved
// profiles. This module is the same *design*, written from scratch
// for this project: our styles live in the same ASS units our
// render uses, and the sizes are Neon's own numbers — measured
// 2026-12-08, FontSize N renders about N x 0.82 px tall on a
// 1080x1920 frame (72 -> ~59px, 11 -> ~9px, i.e. unreadable).
// The first version "rescaled" Neon's 72 down to 11 on a false
// claim that libass scales by video_height / 288 — it does not, and
// the captions came out tiny. Do not rescale again. Our colours are
// hex (#RRGGBB) validated here, and nothing is copied from Neon's code.
//
// A style is a preset plus per-draft overrides, stored on the draft
// as `draft.captionStyle`. The render burns the resolved style into
// a full .ass file (src/ass-captions.js); the .srt export stays
// plain text. Changing the style re-renders — same rule as Neon
// ("burned-in captions require encoding a new final MP4").
export const CAPTION_STYLES = {
  clean: {
    label: "Clean",
    blurb: "White on a dark box, whole line at once. The original auto-studio look.",
    font: "Arial",
    size: 64,
    textColor: "#FFFFFF",
    activeColor: "#FFFFFF",
    outlineColor: "#000000",
    border: 1,
    shadow: 0,
    background: "box",
    animation: "full_line",
    position: "bottom",
    case: "mixed",
    maxWords: 5,
    pop: 0,
  },
  karaoke: {
    label: "Karaoke",
    blurb: "White line, the word being spoken turns yellow. Neon's default style.",
    font: "Arial",
    size: 72,
    textColor: "#FFFFFF",
    activeColor: "#FFE500",
    outlineColor: "#000000",
    border: 4,
    shadow: 2,
    background: "none",
    animation: "highlight",
    position: "bottom",
    case: "upper",
    maxWords: 4,
    pop: 0,
  },
  neon: {
    label: "Neon",
    blurb: "Lime words, pink active word, purple outline — the GTA Neon look.",
    font: "Arial",
    size: 72,
    textColor: "#EFFF43",
    activeColor: "#FF45A8",
    outlineColor: "#310C56",
    border: 4,
    shadow: 3,
    background: "none",
    animation: "highlight",
    position: "bottom",
    case: "upper",
    maxWords: 4,
    pop: 0,
  },
  hormozi: {
    label: "Hormozi",
    blurb: "Big white words, yellow active word that pops in. Bold, high contrast.",
    font: "Arial",
    size: 80,
    textColor: "#FFFFFF",
    activeColor: "#FFFF00",
    outlineColor: "#000000",
    border: 5,
    shadow: 2,
    background: "none",
    animation: "pop_in",
    position: "bottom",
    case: "upper",
    maxWords: 4,
    pop: 112,
  },
  mrbeast: {
    label: "MrBeast",
    blurb: "Yellow words, orange active word, thick black outline. Loud by design.",
    font: "Arial",
    size: 88,
    textColor: "#FFFF00",
    activeColor: "#FF6600",
    outlineColor: "#000000",
    border: 6,
    shadow: 3,
    background: "none",
    animation: "pop_in",
    position: "bottom",
    case: "upper",
    maxWords: 3,
    pop: 112,
  },
  tiktok: {
    label: "TikTok",
    blurb: "Classic TikTok: mixed case, black stroke, lime word being spoken.",
    font: "Arial",
    size: 64,
    textColor: "#FFFFFF",
    activeColor: "#D4FB58",
    outlineColor: "#000000",
    border: 4,
    shadow: 2,
    background: "none",
    animation: "highlight",
    position: "bottom",
    case: "mixed",
    maxWords: 4,
    pop: 0,
  },
  oneword: {
    label: "One word",
    blurb: "One huge word at a time, centre frame. Maximum punch, minimum reading.",
    font: "Arial",
    size: 96,
    textColor: "#FFE500",
    activeColor: "#FFE500",
    outlineColor: "#000000",
    border: 6,
    shadow: 3,
    background: "none",
    animation: "one_by_one",
    position: "middle",
    case: "upper",
    maxWords: 1,
    pop: 116,
  },
};

export const CAPTION_STYLE_IDS = Object.keys(CAPTION_STYLES);
export const DEFAULT_STYLE_ID = "clean";
export const CAPTION_ANIMATIONS = ["highlight", "full_line", "pop_in", "one_by_one"];
export const CAPTION_POSITIONS = ["bottom", "middle", "top"];
export const CAPTION_CASES = ["upper", "mixed", "lower"];

// #RRGGBB -> ASS colour &H00BBGGRR& (alpha 00 = opaque). libass
// colours are BGR, so the channels swap.
export function assColor(hex) {
  const h = String(hex ?? "").toUpperCase();
  if (!/^#[0-9A-F]{6}$/.test(h)) return "&H00FFFFFF&";
  return `&H00${h.slice(5, 7)}${h.slice(3, 5)}${h.slice(1, 3)}&`;
}

function isHex(value) {
  return typeof value === "string" && /^#[0-9A-Fa-f]{6}$/.test(value);
}

function clampInt(value, fallback, lo, hi) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, Math.round(n)));
}

function cleanFont(value, fallback) {
  if (typeof value !== "string") return fallback;
  const font = value.trim().replace(/[^A-Za-z0-9 \-]/g, "").slice(0, 64);
  return font || fallback;
}

// Normalise a stored / submitted caption style into the full
// resolved shape. Unknown style ids fall back to Clean; every field
// is allow-listed and ranged, so a crafted request cannot smuggle
// ASS override tags or an absurd font size into a render.
export function validateCaptionStyle(input = {}) {
  const raw = input && typeof input === "object" ? input : {};
  const preset = CAPTION_STYLES[raw.styleId] ?? CAPTION_STYLES[DEFAULT_STYLE_ID];
  const styleId = CAPTION_STYLES[raw.styleId] ? raw.styleId : DEFAULT_STYLE_ID;
  return {
    styleId,
    font: cleanFont(raw.font, preset.font),
    size: clampInt(raw.size ?? preset.size, preset.size, 32, 120),
    textColor: isHex(raw.textColor) ? raw.textColor.toUpperCase() : preset.textColor,
    activeColor: isHex(raw.activeColor) ? raw.activeColor.toUpperCase() : preset.activeColor,
    outlineColor: isHex(raw.outlineColor) ? raw.outlineColor.toUpperCase() : preset.outlineColor,
    border: clampInt(raw.border ?? preset.border, preset.border, 0, 10),
    shadow: clampInt(raw.shadow ?? preset.shadow, preset.shadow, 0, 5),
    background: raw.background === "box" || raw.background === "none" ? raw.background : preset.background,
    animation: CAPTION_ANIMATIONS.includes(raw.animation) ? raw.animation : preset.animation,
    position: CAPTION_POSITIONS.includes(raw.position) ? raw.position : preset.position,
    case: CAPTION_CASES.includes(raw.case) ? raw.case : preset.case,
    maxWords: clampInt(raw.maxWords ?? preset.maxWords, preset.maxWords, 1, 6),
    pop: clampInt(raw.pop ?? preset.pop, preset.pop, 0, 130),
  };
}

// The effective style for a draft: its stored overrides on top of
// its preset. A draft with no captionStyle renders Clean — the
// behaviour before styles existed.
export function resolveCaptionStyle(draft) {
  return validateCaptionStyle(draft?.captionStyle ?? {});
}

// Full preset list for the API / UI editor: id, label, blurb and
// the preset's own defaults, so the editor can fill in a preset's
// size / colours / position when the user picks it. No secrets.
export function captionStyleList() {
  return CAPTION_STYLE_IDS.map((id) => ({
    id,
    label: CAPTION_STYLES[id].label,
    blurb: CAPTION_STYLES[id].blurb,
    font: CAPTION_STYLES[id].font,
    size: CAPTION_STYLES[id].size,
    textColor: CAPTION_STYLES[id].textColor,
    activeColor: CAPTION_STYLES[id].activeColor,
    outlineColor: CAPTION_STYLES[id].outlineColor,
    background: CAPTION_STYLES[id].background,
    animation: CAPTION_STYLES[id].animation,
    position: CAPTION_STYLES[id].position,
    case: CAPTION_STYLES[id].case,
    maxWords: CAPTION_STYLES[id].maxWords,
  }));
}
