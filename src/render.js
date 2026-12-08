#!/usr/bin/env node
// Caption-burning render step — turns a draft into a real
// 1080x1920 MP4: AI voiceover narrating the draft (src/voiceover.js,
// gTTS), captions burned in and timed to the real audio
// (src/ass-captions.js), on a living generated background.
//
// HONEST LIMIT — GENERATED PICTURE: this project has no real source
// footage (fixture data only), so the picture is a generated FFmpeg
// gradient with a slow pan, hue drift, a per-line scene bar and a
// progress bar — NOT real content. The AUDIO is real (AI voiceover
// of the draft's own words) and the caption timings are the
// voiceover's measured line spans. Replace the background with real
// footage before publishing anything rendered here.
//
// Usage: node src/render.js <draft-id>
//   Writes data/renders/<draft-id>.mp4, .srt, .ass and
//   .voiceover.mp3 (all git-ignored). Exits non-zero with a clear
//   message when the draft id is missing/unknown, ffmpeg is missing,
//   gTTS is missing, or ffmpeg fails.
import { spawn, spawnSync } from "node:child_process";
import { writeFileSync, mkdirSync, existsSync, rmSync, mkdtempSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { loadState } from "./store.js";
import { srtTime, planFromTimedLines } from "./captions.js";
import { resolveCaptionStyle } from "./caption-styles.js";
import { buildAss } from "./ass-captions.js";
import { buildVoiceover } from "./voiceover.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
export const rendersDir = join(root, "data", "renders");

// Caption style used to live in one hard-coded force_style string
// (white, box, FontSize 11). It now lives in the draft: the render
// builds a full .ass file from the draft's resolved caption style
// (src/caption-styles.js + src/ass-captions.js) and burns THAT — so
// a style change re-renders with new colours, size, position and
// word-highlight animation. The .srt export is still written
// alongside for download. NOTE on the numbers (measured
// 2026-12-08, do not "fix" from theory): FontSize N renders about
// N x 0.82 px tall on a 1080x1920 frame — 72 is ~59px, readable;
// 11 was ~9px, tiny. libass does NOT scale by video_height / 288
// here, whatever the ASS spec suggests. Preset sizes live in
// src/caption-styles.js.

// Gradient for the demo background (dark teal, generated at 1440x2560
// so the slow crop-pan below has room to move without showing edges).
const BG_GRADIENT = "gradients=s=1440x2560:c0=0x0f2027:c1=0x203a43:c2=0x2c5364";

export function usageError(message) {
  return `render: ${message}\nUsage: node src/render.js <draft-id>\n  <draft-id> is a draft id from data/state.json (see: npm run make, then GET /api/drafts)`;
}

// Build the .srt text from a caption plan. Reuses captions.js timing
// (srtTime) and the plan's lines — no caption logic duplicated here.
// Falls back to a stored plan.srt if the plan has no lines.
export function srtFromPlan(plan) {
  if (plan?.lines?.length) {
    return (
      plan.lines
        .map((l, i) => `${i + 1}\n${srtTime(l.start)} --> ${srtTime(l.end)}\n${l.text}`)
        .join("\n\n") + "\n"
    );
  }
  if (typeof plan?.srt === "string" && plan.srt.trim()) return plan.srt.trimEnd() + "\n";
  throw new Error("caption plan has no lines and no .srt text");
}

// Escape a file path for the subtitles filter: inside filter args,
// ':' separates options and "'" ends quoting, so both must be escaped.
// Draft ids contain ':' (e.g. draft-@financewala:salary), so this is
// not theoretical — an unescaped path breaks the filter.
export function escapeSubtitlesPath(path) {
  return "'" + path.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/:/g, "\\:") + "'";
}

// The video filter chain: slow pan across the oversized gradient,
// gentle hue drift so the picture is alive rather than a still,
// one coloured scene bar per narration line (top edge, only while
// that line is spoken), a progress bar along the bottom edge, then
// the captions burned in from the .ass file (style embedded in it).
// Bars are drawbox filters with enable=between(t,...) — cheap, no
// extra inputs. Colours are hex without '#', as drawbox wants them.
export function videoFilter(subsPath, { bars = [], totalS = 30 } = {}) {
  const total = Math.max(1, Number(totalS) || 30);
  const parts = [
    "crop=1080:1920:x='(in_w-out_w)*(0.5+0.5*sin(t/8))':y='(in_h-out_h)*(0.5+0.5*cos(t/11))'",
    "hue=h='18*sin(t/14)'",
  ];
  for (const bar of bars) {
    parts.push(
      `drawbox=x=0:y=0:w=1080:h=14:color=${bar.color}:t=fill:enable='between(t,${bar.start},${bar.end})'`,
    );
  }
  parts.push(`drawbox=x=0:y=1906:w='1080*t/${total}':h=8:color=EFFF43:t=fill`);
  parts.push(`subtitles=${escapeSubtitlesPath(subsPath)}`);
  return parts.join(",");
}

// Scene-bar colours, one per narration line, cycling per niche.
// The palette is the niche's identity in the picture: finance is
// teal/lime, tech is violet/sky, fitness is orange/pink.
export const SCENE_PALETTES = {
  finance: ["2DD4BF", "A3E635", "38BDF8", "FACC15"],
  tech: ["A78BFA", "38BDF8", "EFFF43", "F472B6"],
  fitness: ["FB923C", "F472B6", "FACC15", "2DD4BF"],
  general: ["EFFF43", "38BDF8", "A78BFA", "FB923C"],
};

export function sceneBars(lines, niche) {
  const palette = SCENE_PALETTES[niche] ?? SCENE_PALETTES.general;
  return (Array.isArray(lines) ? lines : []).map((line, i) => ({
    start: line.start,
    end: line.end,
    color: palette[i % palette.length],
  }));
}

// Full ffmpeg argument list for the render (background image in,
// voiceover audio in, captioned 1080x1920 MP4 with audio out).
// Pure function of its inputs so tests can check the command
// without running ffmpeg.
export function buildFfmpegArgs({ durationS, subsPath, bgPath, audioPath, outPath, bars = [] }) {
  const duration = Math.max(1, Number(durationS) || 30);
  const args = [
    "-y",
    "-v",
    "error",
    "-loop",
    "1",
    "-i",
    bgPath,
  ];
  if (audioPath) args.push("-i", audioPath);
  args.push(
    "-t",
    String(duration),
    "-vf",
    videoFilter(subsPath, { bars, totalS: duration }),
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-preset",
    "veryfast",
    "-r",
    "30",
    "-movflags",
    "+faststart",
  );
  if (audioPath) args.push("-c:a", "aac", "-b:a", "128k");
  else args.push("-an");
  args.push(outPath);
  return args;
}

// Arguments for the one-frame demo-background gradient image.
export function buildBackgroundArgs(bgPath) {
  return ["-y", "-v", "error", "-f", "lavfi", "-i", BG_GRADIENT, "-frames:v", "1", bgPath];
}

export function ffmpegAvailable(ffmpegBin = "ffmpeg") {
  try {
    const res = spawnSync(ffmpegBin, ["-version"], { stdio: "ignore" });
    return res.status === 0;
  } catch {
    return false;
  }
}

// The error when ffmpeg is not runnable on THIS machine. It says
// only what was actually checked — the binary is not found here —
// and gives the Windows install steps, because that is the machine
// most likely to hit this. It NEVER quotes a version "on this VM":
// the old text ("install FFmpeg to render (this VM has 8.1.2)") told
// a Windows user without FFmpeg that the machine they were on had
// it — the exact opposite of the truth. A version hint belongs only
// where ffmpeg was actually detected, which is never on this path.
export function ffmpegMissingMessage(ffmpegBin = "ffmpeg") {
  return [
    `FFmpeg is not installed on this machine (${ffmpegBin} not found) — rendering needs FFmpeg.`,
    `Windows: install it with: winget install Gyan.FFmpeg`,
    `Or download it from https://ffmpeg.org/download.html, unzip it, and add the bin folder to your PATH.`,
    `Then check it with: ffmpeg -version`,
    `Full steps: docs/LOCAL_SETUP.md, section "FFmpeg for rendering (Windows)".`,
  ].join("\n");
}

function runFfmpeg(args, ffmpegBin = "ffmpeg") {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegBin, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", (err) =>
      // ENOENT = the binary is not there at all — same missing-ffmpeg
      // situation as the pre-flight check, so the same install steps.
      // Any other spawn error is reported as-is.
      reject(err.code === "ENOENT" ? new Error(ffmpegMissingMessage(ffmpegBin)) : new Error(`could not run ${ffmpegBin}: ${err.message}`)),
    );
    child.on("close", (code) => {
      if (code === 0) return resolve();
      reject(new Error(`ffmpeg exited with code ${code}: ${stderr.trim().slice(-500) || "(no output)"}`));
    });
  });
}

// Render one draft. Returns { mp4, srt, ass, voiceover, durationS,
// styleId, narration } (absolute paths). The voiceover is built
// FIRST: its measured line spans set the video's duration and the
// caption plan, so captions and audio always agree. The .ass file
// carries the draft's resolved caption style and is what gets
// burned in; the .srt is the plain-text export; the voiceover MP3
// is copied next to them for download. Throws with a clear message
// on any failure; never leaves a partial .mp4 behind (a failed
// encode is deleted). A missing gTTS install fails here with
// install steps — a silent video is not a fallback.
export async function renderDraft(draft, { outDir = rendersDir, ffmpeg = "ffmpeg" } = {}) {
  if (!draft || typeof draft.id !== "string" || !draft.id) {
    throw new Error("renderDraft needs a draft with an id");
  }
  if (!ffmpegAvailable(ffmpeg)) {
    throw new Error(ffmpegMissingMessage(ffmpeg));
  }
  mkdirSync(outDir, { recursive: true });
  const srtPath = join(outDir, `${draft.id}.srt`);
  const assPath = join(outDir, `${draft.id}.ass`);
  const outPath = join(outDir, `${draft.id}.mp4`);
  const voOutPath = join(outDir, `${draft.id}.voiceover.mp3`);

  // Voiceover first — its audio sets the timing for everything.
  // The temp dir holds the per-line MP3s and the background image;
  // it is deleted after the render, so the voiceover is copied out
  // before that.
  const workDir = mkdtempSync(join(tmpdir(), "picks-studio-render-"));
  try {
    const voiceover = await buildVoiceover(draft, workDir, { ffmpeg });
    const plan = planFromTimedLines(voiceover.lines);
    if (!plan.lines.length) throw new Error("voiceover produced no caption lines");
    const durationS = voiceover.totalS;
    const srtText = srtFromPlan(plan);
    const style = resolveCaptionStyle(draft);
    const assText = buildAss(plan, style);
    writeFileSync(srtPath, srtText);
    writeFileSync(assPath, assText);
    copyFileSync(voiceover.mp3, voOutPath);

    // Generated background only — see the header comment.
    const bgPath = join(workDir, "bg.png");
    await runFfmpeg(buildBackgroundArgs(bgPath), ffmpeg);
    await runFfmpeg(
      buildFfmpegArgs({
        durationS,
        subsPath: assPath,
        bgPath,
        audioPath: voiceover.mp3,
        outPath,
        bars: sceneBars(voiceover.lines, draft.niche),
      }),
      ffmpeg,
    );
    return { mp4: outPath, srt: srtPath, ass: assPath, voiceover: voOutPath, durationS, styleId: style.styleId, narration: voiceover.lines };
  } catch (err) {
    if (existsSync(outPath)) rmSync(outPath, { force: true });
    throw err;
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

export function findDraft(state, id) {
  return (state?.drafts ?? []).find((d) => d.id === id) ?? null;
}

// --- CLI ---
async function main(argv) {
  const [id, ...extra] = argv;
  if (!id || extra.length > 0) {
    console.error(usageError(!id ? "missing draft id" : `expected one draft id, got ${argv.length}`));
    process.exitCode = 1;
    return;
  }
  const state = loadState();
  const draft = findDraft(state, id);
  if (!draft) {
    console.error(usageError(`unknown draft id "${id}" — run "npm run make" first, then check /api/drafts for ids`));
    process.exitCode = 1;
    return;
  }
  console.log(`Rendering "${draft.title}" — AI voiceover first, then the video…`);
  console.log("Generated background — gradient, NOT real footage. Replace with real footage before publishing.");
  try {
    const { mp4, srt, ass, voiceover, durationS, styleId, narration } = await renderDraft(draft);
    console.log(`Done: ${durationS}s, 1080x1920, captions burned in (style: ${styleId}), AI voiceover (${narration.length} lines).`);
    console.log(`  video: ${mp4}`);
    console.log(`  captions: ${srt}`);
    console.log(`  styled captions: ${ass}`);
    console.log(`  voiceover: ${voiceover}`);
  } catch (err) {
    console.error(`render failed: ${err.message}`);
    process.exitCode = 1;
  }
}

const isCli = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isCli) await main(process.argv.slice(2));
