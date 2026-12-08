#!/usr/bin/env node
// Caption-burning render step — turns a draft's caption plan into a
// real 1080x1920 MP4 with the captions burned in (FFmpeg subtitles
// filter). Zero dependencies: shells out to the system `ffmpeg` binary.
//
// HONEST LIMIT — DEMO BACKGROUND: this project has no real source
// footage (fixture data only), so the video track is a generated
// FFmpeg lavfi gradient with a slow pan — NOT real content. The
// captions and timing are the draft's real ones; the picture behind
// them is a placeholder. Replace the background with real footage
// before publishing anything rendered here.
//
// Usage: node src/render.js <draft-id>
//   Writes data/renders/<draft-id>.mp4 and data/renders/<draft-id>.srt
//   (both git-ignored). Exits non-zero with a clear message when the
//   draft id is missing/unknown, ffmpeg is missing, or ffmpeg fails.
import { spawn, spawnSync } from "node:child_process";
import { writeFileSync, mkdirSync, existsSync, rmSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { loadState } from "./store.js";
import { buildCaptionPlan, srtTime } from "./captions.js";
import { resolveCaptionStyle } from "./caption-styles.js";
import { buildAss } from "./ass-captions.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
export const rendersDir = join(root, "data", "renders");

// Caption style used to live in one hard-coded force_style string
// (white, box, FontSize 11). It now lives in the draft: the render
// builds a full .ass file from the draft's resolved caption style
// (src/caption-styles.js + src/ass-captions.js) and burns THAT — so
// a style change re-renders with new colours, size, position and
// word-highlight animation. The .srt export is still written
// alongside for download. NOTE on the numbers: libass scales ASS
// sizes by video_height / 288, so on a 1920-tall frame FontSize 11
// renders at ~70px. FontSize 44 was tried first and filled the
// whole frame — do not "fix" these small numbers upwards.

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

// The video filter chain: slow pan across the oversized demo gradient,
// then burn the captions in from the .ass file (style embedded in it).
export function videoFilter(subsPath) {
  return (
    "crop=1080:1920:x='(in_w-out_w)*(0.5+0.5*sin(t/8))':y='(in_h-out_h)*(0.5+0.5*cos(t/11))'," +
    `subtitles=${escapeSubtitlesPath(subsPath)}`
  );
}

// Full ffmpeg argument list for the render (background image in,
// captioned 1080x1920 MP4 out). Pure function of its inputs so tests
// can check the command without running ffmpeg.
export function buildFfmpegArgs({ durationS, subsPath, bgPath, outPath }) {
  const duration = Math.max(1, Number(durationS) || 30);
  return [
    "-y",
    "-v",
    "error",
    "-loop",
    "1",
    "-i",
    bgPath,
    "-t",
    String(duration),
    "-vf",
    videoFilter(subsPath),
    "-an",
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
    outPath,
  ];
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

// Render one draft. Returns { mp4, srt, ass, durationS, styleId }
// (absolute paths). The .ass file carries the draft's resolved
// caption style (colours, size, position, word-highlight animation)
// and is what gets burned in; the .srt is the plain-text export.
// Throws with a clear message on any failure; never leaves a
// partial .mp4 behind (a failed encode is deleted).
export async function renderDraft(draft, { outDir = rendersDir, ffmpeg = "ffmpeg" } = {}) {
  if (!draft || typeof draft.id !== "string" || !draft.id) {
    throw new Error("renderDraft needs a draft with an id");
  }
  if (!ffmpegAvailable(ffmpeg)) {
    throw new Error(ffmpegMissingMessage(ffmpeg));
  }
  const durationS = Math.max(1, Number(draft.durationS) || 30);
  const plan = draft.captions?.lines?.length || draft.captions?.srt
    ? draft.captions
    : buildCaptionPlan({ hook: draft.hook ?? "", text: draft.script ?? "" }, durationS);
  const srtText = srtFromPlan(plan);
  const style = resolveCaptionStyle(draft);
  const assText = buildAss(plan, style);

  mkdirSync(outDir, { recursive: true });
  const srtPath = join(outDir, `${draft.id}.srt`);
  const assPath = join(outDir, `${draft.id}.ass`);
  const outPath = join(outDir, `${draft.id}.mp4`);
  writeFileSync(srtPath, srtText);
  writeFileSync(assPath, assText);

  // Demo background only — see the header comment. Generated into a
  // temp dir and deleted after the render; it is not the content.
  const workDir = mkdtempSync(join(tmpdir(), "picks-studio-render-"));
  const bgPath = join(workDir, "bg.png");
  try {
    await runFfmpeg(buildBackgroundArgs(bgPath), ffmpeg);
    await runFfmpeg(buildFfmpegArgs({ durationS, subsPath: assPath, bgPath, outPath }), ffmpeg);
  } catch (err) {
    if (existsSync(outPath)) rmSync(outPath, { force: true });
    throw err;
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
  return { mp4: outPath, srt: srtPath, ass: assPath, durationS, styleId: style.styleId };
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
  console.log(`Rendering "${draft.title}" (${draft.durationS}s, ${draft.captions?.lines?.length ?? 0} caption lines)…`);
  console.log("Demo background — generated gradient, NOT real footage. Replace with real footage before publishing.");
  try {
    const { mp4, srt, ass, durationS, styleId } = await renderDraft(draft);
    console.log(`Done: ${durationS}s, 1080x1920, captions burned in (style: ${styleId}).`);
    console.log(`  video: ${mp4}`);
    console.log(`  captions: ${srt}`);
    console.log(`  styled captions: ${ass}`);
  } catch (err) {
    console.error(`render failed: ${err.message}`);
    process.exitCode = 1;
  }
}

const isCli = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isCli) await main(process.argv.slice(2));
