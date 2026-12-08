// Caption styles: presets, validation, ASS colour conversion.
// (Neon-inspired design, original implementation — see
// docs/NEON_EVIDENCE.md.)
import test from "node:test";
import assert from "node:assert/strict";
import {
  CAPTION_STYLES,
  CAPTION_STYLE_IDS,
  DEFAULT_STYLE_ID,
  assColor,
  validateCaptionStyle,
  resolveCaptionStyle,
  captionStyleList,
} from "../src/caption-styles.js";

test("seven presets exist, each with the fields the render needs", () => {
  assert.deepEqual([...CAPTION_STYLE_IDS].sort(), ["clean", "hormozi", "karaoke", "mrbeast", "neon", "oneword", "tiktok"]);
  for (const id of CAPTION_STYLE_IDS) {
    const s = CAPTION_STYLES[id];
    assert.equal(typeof s.label, "string");
    assert.equal(typeof s.font, "string");
    assert.ok(s.size >= 32 && s.size <= 120, `${id} size in range`);
    assert.match(s.textColor, /^#[0-9A-F]{6}$/);
    assert.match(s.activeColor, /^#[0-9A-F]{6}$/);
    assert.match(s.outlineColor, /^#[0-9A-F]{6}$/);
    assert.ok(["highlight", "full_line", "pop_in", "one_by_one"].includes(s.animation), `${id} animation`);
    assert.ok(["bottom", "middle", "top"].includes(s.position), `${id} position`);
    assert.ok(s.maxWords >= 1 && s.maxWords <= 6, `${id} maxWords`);
  }
});

test("clean is the default and matches the old hard-coded look", () => {
  assert.equal(DEFAULT_STYLE_ID, "clean");
  const clean = resolveCaptionStyle({});
  assert.equal(clean.styleId, "clean");
  assert.equal(clean.textColor, "#FFFFFF");
  assert.equal(clean.background, "box");
  assert.equal(clean.animation, "full_line");
  assert.equal(clean.position, "bottom");
});

test("assColor converts #RRGGBB to ASS &H00BBGGRR&", () => {
  assert.equal(assColor("#EFFF43"), "&H0043FFEF&");
  assert.equal(assColor("#000000"), "&H00000000&");
  assert.equal(assColor("#FFFFFF"), "&H00FFFFFF&");
  assert.equal(assColor("not-a-colour"), "&H00FFFFFF&");
});

test("validateCaptionStyle allow-lists everything, falls back per field", () => {
  const v = validateCaptionStyle({
    styleId: "neon",
    size: 200,
    textColor: "#zzzzzz",
    activeColor: "#FF45A8",
    animation: "explode",
    position: "sideways",
    case: "SHOUT",
    maxWords: 0,
    font: "Arial; rm -rf /",
  });
  assert.equal(v.styleId, "neon");
  assert.equal(v.size, 120, "size clamped to the max");
  assert.equal(v.textColor, "#EFFF43", "bad hex falls back to the preset");
  assert.equal(v.activeColor, "#FF45A8", "good hex kept");
  assert.equal(v.animation, "highlight", "unknown animation falls back to the preset");
  assert.equal(v.position, "bottom");
  assert.equal(v.case, "upper");
  assert.equal(v.maxWords, 1, "maxWords clamped to the min");
  assert.doesNotMatch(v.font, /;/, "font cannot smuggle shell/ASS syntax");
});

test("validateCaptionStyle with no input resolves Clean; unknown id falls back", () => {
  assert.equal(validateCaptionStyle().styleId, "clean");
  assert.equal(validateCaptionStyle({ styleId: "nope" }).styleId, "clean");
  assert.equal(validateCaptionStyle(null).styleId, "clean");
});

test("resolveCaptionStyle uses the draft's stored style", () => {
  const resolved = resolveCaptionStyle({ captionStyle: { styleId: "karaoke", size: 72 } });
  assert.equal(resolved.styleId, "karaoke");
  assert.equal(resolved.size, 72);
  assert.equal(resolved.activeColor, "#FFE500", "other fields stay the preset's");
});

test("captionStyleList exposes every preset for the editor", () => {
  const list = captionStyleList();
  assert.equal(list.length, 7);
  const neon = list.find((s) => s.id === "neon");
  assert.equal(neon.label, "Neon");
  assert.equal(neon.size, 72);
  assert.equal(neon.animation, "highlight");
});
