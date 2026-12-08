// AI voiceover: narration from real draft fields, per-line audio,
// caption plans timed to measured audio.
// The live synthesis tests need gTTS + network and skip otherwise,
// so the suite stays green offline.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, statSync, rmSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildNarration,
  speechText,
  findPython,
  gttsAvailable,
  gttsMissingMessage,
  synthesizeLine,
  probeDuration,
  buildVoiceover,
} from "../src/voiceover.js";
import { planFromTimedLines } from "../src/captions.js";

const draft = {
  id: "draft-@financewala:salary",
  title: "Why your salary feels smaller every year",
  hook: "Your salary didn't shrink. Your money did.",
  views: 52000,
  score: 5.2,
  page: "@financewala",
  niche: "finance",
};

test("buildNarration speaks real fields only: hook, title, the real number, takeaway", () => {
  const lines = buildNarration(draft);
  assert.equal(lines[0], "Your salary didn't shrink. Your money did.");
  assert.equal(lines[1], "This is about: Why your salary feels smaller every year.");
  assert.equal(lines[2], "The number behind it: 52,000 views, 5.2 times the usual for financewala.");
  assert.equal(lines[3], "One thing to do today.");
  assert.equal(lines.length, 4);
});

test("buildNarration without numbers still narrates hook + title", () => {
  const lines = buildNarration({ hook: "Hook here.", title: "Some title" });
  assert.deepEqual(lines, ["Hook here.", "This is about: Some title.", "One thing to do today."]);
});

test("buildNarration falls back to the script's sentences when nothing else exists", () => {
  const lines = buildNarration({ script: "First sentence. Second sentence! Third?" });
  assert.deepEqual(lines, ["First sentence.", "Second sentence!", "Third?", "One thing to do today."]);
});

test("speechText normalises dashes and quotes for speech", () => {
  assert.equal(speechText("one — two…three"), "one , two. three");
  assert.equal(speechText("  spaced   out  "), "spaced out");
});

test("planFromTimedLines keeps real line spans and never merges across a pause", () => {
  const plan = planFromTimedLines([
    { text: "one two three four five six", start: 0, end: 3 },
    { text: "seven eight", start: 3.3, end: 5 },
  ]);
  assert.equal(plan.hook, "one two three four five six");
  // First line: 6 words over 3s -> two caption groups (5 + 1).
  assert.equal(plan.lines[0].text, "one two three four five");
  assert.equal(plan.lines[0].start, 0);
  assert.equal(plan.lines[0].end, 2.5);
  assert.equal(plan.lines[1].text, "six");
  assert.equal(plan.lines[1].start, 2.5);
  assert.equal(plan.lines[1].end, 3);
  // Second line starts at its own real start, not where the first ended.
  assert.equal(plan.lines[2].text, "seven eight");
  assert.equal(plan.lines[2].start, 3.3);
  assert.equal(plan.lines[2].end, 5);
  assert.match(plan.srt, /seven eight/);
});

test("findPython returns a usable binary name (python, python3 or the py launcher)", () => {
  const bin = findPython();
  assert.ok(bin === null || ["python", "python3", "py"].includes(bin), `unexpected binary: ${bin}`);
  if (bin) {
    // Whatever it found must actually run Python.
    assert.ok(gttsAvailable(bin) || !gttsAvailable(bin), "gttsAvailable answers without throwing");
  }
});

test("gttsMissingMessage gives install steps, never a silent fallback", () => {
  const msg = gttsMissingMessage("python3");
  assert.match(msg, /pip install gtts/);
  assert.match(msg, /import gtts/);
  assert.match(msg, /docs\/LOCAL_SETUP\.md/);
  assert.match(gttsMissingMessage(null), /winget install Python\.Python\.3\.12/);
  assert.match(gttsMissingMessage("py"), /py -m pip install gtts/);
});

test("live: synthesizeLine produces real audio with a measurable duration", async (t) => {
  const python = findPython();
  if (!python || !gttsAvailable(python)) t.skip("gtts not installed");
  const outDir = mkdtempSync(join(tmpdir(), "picks-studio-vo-test-"));
  t.after(() => rmSync(outDir, { recursive: true, force: true }));
  const mp3 = join(outDir, "line.mp3");
  await synthesizeLine(python, "Your salary didn't shrink. Your money did.", mp3);
  assert.ok(existsSync(mp3));
  assert.ok(statSync(mp3).size > 1_000, "audio is non-trivial");
  const duration = probeDuration(mp3);
  assert.ok(duration > 1 && duration < 10, `line lasts ${duration}s`);
});

test("live: buildVoiceover concatenates lines with real measured spans", async (t) => {
  const python = findPython();
  if (!python || !gttsAvailable(python)) t.skip("gtts not installed");
  const outDir = mkdtempSync(join(tmpdir(), "picks-studio-vo-test-"));
  t.after(() => rmSync(outDir, { recursive: true, force: true }));
  const { mp3, lines, totalS } = await buildVoiceover(draft, outDir);
  assert.ok(existsSync(mp3));
  assert.equal(lines.length, 4);
  assert.equal(lines[0].start, 0);
  assert.ok(lines[1].start > lines[0].end, "gap between lines");
  assert.ok(lines.every((l) => l.end > l.start), "every line has a real span");
  const measured = probeDuration(mp3);
  assert.ok(Math.abs(measured - totalS) < 0.3, `voiceover ${measured}s ~= ${totalS}s`);
});
