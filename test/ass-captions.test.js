// Word-timed ASS captions: grouping, per-word highlight events,
// animations, positions. Mechanism adapted from NeonClipping's
// captions.py (see docs/NEON_EVIDENCE.md); code is original.
import test from "node:test";
import assert from "node:assert/strict";
import { buildCaptionPlan } from "../src/captions.js";
import { validateCaptionStyle } from "../src/caption-styles.js";
import { assTime, escapeAssText, groupWords, wordsOfPlan, buildAss } from "../src/ass-captions.js";

function planFor(text, durationS = 20) {
  return buildCaptionPlan({ hook: "Hook.", text }, durationS);
}

test("assTime formats H:MM:SS.cc", () => {
  assert.equal(assTime(0), "0:00:00.00");
  assert.equal(assTime(61.5), "0:01:01.50");
  assert.equal(assTime(3661.234), "1:01:01.23");
  assert.equal(assTime(-3), "0:00:00.00");
});

test("escapeAssText neutralises ASS override syntax in words", () => {
  assert.equal(escapeAssText("a{b\\c}d"), "a(b/c)d");
});

test("wordsOfPlan splits each line's words evenly across the line span", () => {
  const plan = planFor("one two three four five six seven eight", 8);
  const words = wordsOfPlan(plan);
  assert.equal(words.length, 8);
  assert.equal(words[0].text, "one");
  assert.equal(words[0].start, 0);
  assert.equal(words[0].end, 1);
  assert.equal(words[7].end, 8);
});

test("groupWords breaks after punctuation and never past maxWords", () => {
  const words = [
    { text: "one", start: 0, end: 1 },
    { text: "two.", start: 1, end: 2 },
    { text: "three", start: 2, end: 3 },
    { text: "four", start: 3, end: 4 },
    { text: "five", start: 4, end: 5 },
    { text: "six", start: 5, end: 6 },
  ];
  const groups = groupWords(words, { maxWords: 4, maxChars: 100 });
  assert.deepEqual(
    groups.map((g) => g.map((w) => w.text)),
    [["one", "two."], ["three", "four", "five", "six"]],
  );
});

test("groupWords rebalances a 4+1 split to 3+2", () => {
  const words = ["a", "b", "c", "d", "e"].map((t, i) => ({ text: t, start: i, end: i + 1 }));
  const groups = groupWords(words, { maxWords: 4, maxChars: 100 });
  // 4+1 rebalances to 3+2 (Neon's rule): first group 3, second 2.
  assert.deepEqual(
    groups.map((g) => g.map((w) => w.text)),
    [["a", "b", "c"], ["d", "e"]],
  );
});

test("buildAss highlight: one event per word, newest word in the active colour", () => {
  const plan = planFor("alpha beta gamma delta", 8);
  const ass = buildAss(plan, validateCaptionStyle({ styleId: "karaoke" }));
  assert.match(ass, /\[Script Info\]/);
  assert.match(ass, /PlayResX: 1080/);
  assert.match(ass, /PlayResY: 1920/);
  // Karaoke active colour is yellow #FFE500 -> ASS &H0000E5FF&.
  assert.match(ass, /&H0000E5FF&/);
  const events = ass.split("\n").filter((l) => l.startsWith("Dialogue:"));
  assert.equal(events.length, 4, "one event per word");
  // First event: the first word is active, the rest are white.
  assert.match(events[0], /\\c&H0000E5FF&.*ALPHA/);
  assert.match(events[0], /\\c&H00FFFFFF&.*BETA/);
  // Words are upper-cased by the karaoke preset (tags sit between
  // them, so they are not one contiguous string).
  assert.match(events[0], /ALPHA/);
  assert.match(events[0], /BETA/);
  assert.match(events[0], /GAMMA/);
  assert.match(events[0], /DELTA/);
});

test("buildAss full_line: one event per group, no per-word highlight", () => {
  const plan = planFor("one two three four five six seven eight", 8);
  const ass = buildAss(plan, validateCaptionStyle({ styleId: "clean" }));
  const events = ass.split("\n").filter((l) => l.startsWith("Dialogue:"));
  assert.equal(events.length, 2, "two 5-word lines -> two groups");
  assert.doesNotMatch(ass, /\\t\(0,110/);
  // Clean keeps the dark box background (BorderStyle 3, BackColour &H80000000&).
  assert.match(ass, /Style: Main,Arial,64,&H00FFFFFF&,&H00FFFFFF&,&H00000000&,&H80000000&,-1,0,0,0,100,100,0,0,3,1,0,2,50,50,30,1/);
});

test("buildAss one_by_one shows a single word per event", () => {
  const plan = planFor("red blue green", 6);
  const ass = buildAss(plan, validateCaptionStyle({ styleId: "oneword" }));
  const events = ass.split("\n").filter((l) => l.startsWith("Dialogue:"));
  assert.equal(events.length, 3);
  assert.match(events[0], /RED(?!.*BLUE)/);
  assert.match(events[1], /BLUE(?!.*GREEN)/);
  // One-word style sits mid-frame.
  assert.match(ass, /\\pos\(540,900\)/);
});

test("buildAss pop_in adds the scale-up transform on the newest word", () => {
  const plan = planFor("big news today", 6);
  const ass = buildAss(plan, validateCaptionStyle({ styleId: "hormozi" }));
  assert.match(ass, /\\t\(0,110,\\fscx112\\fscy112\)/);
});

test("buildAss positions: bottom 1450, top 300", () => {
  const plan = planFor("top of frame", 6);
  const bottom = buildAss(plan, validateCaptionStyle({ styleId: "clean" }));
  assert.match(bottom, /\\pos\(540,1450\)/);
  const top = buildAss(plan, validateCaptionStyle({ styleId: "clean", position: "top" }));
  assert.match(top, /\\pos\(540,300\)/);
});

test("buildAss case: tiktok keeps mixed case", () => {
  const plan = planFor("Hello World", 4);
  const ass = buildAss(plan, validateCaptionStyle({ styleId: "tiktok" }));
  // Words carry override tags between them, so they are not one
  // contiguous string — but neither is upper-cased.
  assert.match(ass, /Hello/);
  assert.match(ass, /World/);
  assert.doesNotMatch(ass, /HELLO/);
  assert.doesNotMatch(ass, /WORLD/);
});
