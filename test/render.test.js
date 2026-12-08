import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, statSync, readFileSync, rmSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { buildCaptionPlan } from "../src/captions.js";
import {
  srtFromPlan,
  escapeSubtitlesPath,
  buildFfmpegArgs,
  buildBackgroundArgs,
  ffmpegAvailable,
  ffmpegMissingMessage,
  renderDraft,
  findDraft,
  usageError,
} from "../src/render.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// --- SRT generation from a caption plan ---

test("srtFromPlan writes numbered, timestamped cues from the plan's lines", () => {
  const plan = buildCaptionPlan({ hook: "Hook.", text: "one two three four five six seven" }, 14);
  const srt = srtFromPlan(plan);
  assert.match(srt, /^1\n00:00:00,000 --> 00:00:10,000\none two three four five\n\n2\n00:00:10,000 --> 00:00:14,000\nsix seven\n$/);
  assert.equal(srt.split("\n\n").length, plan.lines.length);
});

test("srtFromPlan falls back to a stored plan.srt and rejects an empty plan", () => {
  assert.equal(srtFromPlan({ srt: "1\n00:00:00,000 --> 00:00:01,000\nHi" }), "1\n00:00:00,000 --> 00:00:01,000\nHi\n");
  assert.throws(() => srtFromPlan({ lines: [] }), /no lines and no \.srt/);
});

// --- FFmpeg command construction (no ffmpeg run) ---

test("subtitles path escaping handles the ':' in draft ids", () => {
  assert.equal(escapeSubtitlesPath("data/renders/draft-@financewala:salary.srt"), "'data/renders/draft-@financewala\\:salary.srt'");
});

test("buildFfmpegArgs targets 1080x1920, the draft duration, voiceover audio, burned-in .ass captions", () => {
  const args = buildFfmpegArgs({
    durationS: 28,
    subsPath: "data/renders/draft-@financewala:503020.ass",
    bgPath: "/tmp/bg.png",
    audioPath: "/tmp/voiceover.mp3",
    outPath: "data/renders/draft-@financewala:503020.mp4",
    bars: [{ start: 0, end: 4, color: "2DD4BF" }],
  });
  assert.ok(args.includes("libx264"));
  assert.ok(args.includes("yuv420p"));
  assert.ok(args.includes("/tmp/voiceover.mp3"), "voiceover is an input");
  assert.ok(args.includes("aac"), "audio encoded, not dropped");
  assert.ok(!args.includes("-an"), "no -an when there is a voiceover");
  assert.equal(args[args.indexOf("-t") + 1], "28");
  const vf = args[args.indexOf("-vf") + 1];
  assert.match(vf, /crop=1080:1920/);
  assert.match(vf, /hue=h=/, "living background: hue drift");
  assert.match(vf, /drawbox=x=0:y=0:w=1080:h=14:color=2DD4BF/, "scene bar for the first line");
  assert.match(vf, /drawbox=x=0:y=1906:w='1080\*t\/28':h=8:color=EFFF43/, "progress bar");
  assert.match(vf, /subtitles='data\/renders\/draft-@financewala\\:503020\.ass'/);
  // The style lives inside the .ass file now, not in a force_style
  // override — a style change re-renders with a new .ass.
  assert.doesNotMatch(vf, /force_style/);
  assert.equal(args.at(-1), "data/renders/draft-@financewala:503020.mp4");
});

test("buildFfmpegArgs without audio keeps -an (no silent-track surprise)", () => {
  const args = buildFfmpegArgs({
    durationS: 10,
    subsPath: "x.ass",
    bgPath: "/tmp/bg.png",
    outPath: "x.mp4",
  });
  assert.ok(args.includes("-an"));
  assert.ok(!args.includes("aac"));
});

test("buildBackgroundArgs generates one frame from the lavfi gradient", () => {
  const args = buildBackgroundArgs("/tmp/bg.png");
  assert.deepEqual(args.slice(0, 4), ["-y", "-v", "error", "-f"]);
  assert.ok(args.some((a) => a.includes("gradients=s=1440x2560")));
  assert.equal(args.at(-1), "/tmp/bg.png");
});

test("findDraft returns the draft or null", () => {
  const state = { drafts: [{ id: "a" }, { id: "b" }] };
  assert.equal(findDraft(state, "b").id, "b");
  assert.equal(findDraft(state, "zzz"), null);
  assert.equal(findDraft({ drafts: [] }, "a"), null);
});

test("usageError states the usage and the problem", () => {
  assert.match(usageError("missing draft id"), /Usage: node src\/render\.js <draft-id>/);
  assert.match(usageError("missing draft id"), /missing draft id/);
});

// --- CLI argument validation (spawns the real CLI, runs no render) ---

test("CLI with no draft id prints usage and exits non-zero", () => {
  const res = spawnSync("node", [join(root, "src/render.js")], { encoding: "utf8" });
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /Usage: node src\/render\.js <draft-id>/);
  assert.match(res.stderr, /missing draft id/);
});

test("CLI with an unknown draft id prints an error and exits non-zero", () => {
  const res = spawnSync("node", [join(root, "src/render.js"), "draft-does-not-exist"], { encoding: "utf8" });
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /unknown draft id "draft-does-not-exist"/);
});

test("CLI with two arguments prints usage and exits non-zero", () => {
  const res = spawnSync("node", [join(root, "src/render.js"), "a", "b"], { encoding: "utf8" });
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /expected one draft id/);
});

test("renderDraft rejects a draft without an id and when ffmpeg is missing", async () => {
  await assert.rejects(() => renderDraft({}), /needs a draft with an id/);
  await assert.rejects(
    () => renderDraft({ id: "x", script: "hi", durationS: 3 }, { ffmpeg: "ffmpeg-definitely-not-here" }),
    /FFmpeg is not installed on this machine/,
  );
});

// The missing-ffmpeg error must name THIS machine, give the Windows
// install steps, and never claim a version exists on some other
// machine (the old text said "this VM has 8.1.2" to a Windows user
// without FFmpeg at all).
test("ffmpegMissingMessage names this machine, gives Windows steps, never mentions a VM", () => {
  const msg = ffmpegMissingMessage("ffmpeg-definitely-not-here");
  assert.match(msg, /FFmpeg is not installed on this machine \(ffmpeg-definitely-not-here not found\)/);
  assert.match(msg, /winget install Gyan\.FFmpeg/);
  assert.match(msg, /ffmpeg\.org\/download\.html/);
  assert.match(msg, /ffmpeg -version/);
  assert.match(msg, /docs\/LOCAL_SETUP\.md/);
  assert.doesNotMatch(msg, /VM/);
  assert.doesNotMatch(msg, /8\.1\.2/);
});

// --- Integration: actually runs ffmpeg + gTTS on a short draft ---
// Needs ffmpeg AND gTTS (network to Google's TTS endpoint); skipped
// where either is missing, so the suite stays green offline.

test("integration: renderDraft produces a real 1080x1920 MP4 with audio + .srt + .ass + voiceover", async (t) => {
  if (!ffmpegAvailable()) t.skip("ffmpeg not installed");
  const { gttsAvailable } = await import("../src/voiceover.js");
  if (!gttsAvailable()) t.skip("gtts not installed");
  const outDir = mkdtempSync(join(tmpdir(), "picks-studio-render-test-"));
  t.after(() => rmSync(outDir, { recursive: true, force: true }));
  const draft = {
    id: "test-render",
    title: "Test render",
    hook: "Hook here.",
    views: 52000,
    score: 5.2,
    page: "@financewala",
    niche: "finance",
    script: "Hook here. This is about: Test render.",
    captionStyle: { styleId: "karaoke" },
  };
  const { mp4, srt, ass, voiceover, durationS, styleId, narration } = await renderDraft(draft, { outDir });
  assert.equal(styleId, "karaoke");
  assert.ok(narration.length >= 3, "hook + about + number lines");
  assert.ok(narration[0].text.startsWith("Hook here."), "narration opens with the hook");
  assert.ok(durationS > 3, `voiceover sets the duration (${durationS}s)`);
  assert.ok(existsSync(mp4), "mp4 exists");
  assert.ok(existsSync(srt), "srt exists");
  assert.ok(existsSync(ass), "ass exists");
  assert.ok(existsSync(voiceover), "voiceover mp3 exists");
  assert.ok(statSync(mp4).size > 10_000, `mp4 is non-trivial (${statSync(mp4).size} bytes)`);
  assert.ok(statSync(voiceover).size > 1_000, "voiceover is non-trivial");
  assert.match(readFileSync(srt, "utf8"), /Hook here/);
  assert.match(readFileSync(srt, "utf8"), /52,000/);
  assert.match(readFileSync(srt, "utf8"), /views, 5\.2 times the usual/);
  // The .ass carries the karaoke style: yellow active word, one
  // Dialogue event per word.
  const assText = readFileSync(ass, "utf8");
  assert.match(assText, /&H0000E5FF&/);
  assert.ok(assText.split("\n").filter((l) => l.startsWith("Dialogue:")).length >= 8);
  // ffprobe: 1080x1920 video AND an audio stream, duration == the
  // voiceover's duration.
  const probe = spawnSync(
    "ffprobe",
    ["-v", "error", "-show_entries", "stream=codec_type,width,height,duration", "-of", "json", mp4],
    { encoding: "utf8" },
  );
  assert.equal(probe.status, 0, probe.stderr);
  const streams = JSON.parse(probe.stdout).streams;
  const video = streams.find((s) => s.codec_type === "video");
  const audio = streams.find((s) => s.codec_type === "audio");
  assert.ok(video, "video stream exists");
  assert.ok(audio, "audio stream exists — the render is not silent");
  assert.equal(video.width, 1080);
  assert.equal(video.height, 1920);
  assert.ok(Math.abs(Number(video.duration) - durationS) < 0.5, `duration ${video.duration} ~= ${durationS}s`);
  assert.ok(Math.abs(Number(audio.duration) - durationS) < 0.5, `audio ${audio.duration} ~= ${durationS}s`);
});
