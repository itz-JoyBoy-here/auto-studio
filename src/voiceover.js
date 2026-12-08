// AI voiceover for rendered Shorts — the draft speaks.
//
// The render used to be silent: captions on a gradient, no audio at
// all. Now every render narrates the draft with an AI voice (gTTS —
// Google's text-to-speech, free, no API key, Indian English) and the
// captions are timed to the REAL audio: each narration line is
// synthesised separately, its duration is measured with ffprobe, and
// the caption plan is built from those measured line spans
// (src/captions.js planFromTimedLines). Words inside a line are
// still spread evenly, but the error is bounded by one line's
// length (a few seconds) instead of the whole video.
//
// What is spoken — buildNarration: the draft's REAL fields only.
// The hook, the title, and the one real number the pick carries
// (views, and how many times the usual). The outline beats in
// draft.script ("The problem in one line — what it costs you") are
// the editorial plan, not spoken words — reading them aloud would
// sound like reading an outline, because that is what they are.
// When Muse writes real scripts from real picks, the narration
// should speak the script itself; until then this is the honest
// speakable form of the draft.
//
// Engine choice: gTTS is the verified engine (synthesis confirmed
// working from this VM 2026-12-08; edge-tts / Microsoft neural
// voices could NOT be verified here — aiohttp TLS to
// speech.platform.bing.com fails from this VM — so they are NOT
// wired in. If edge-tts is ever verified on the render machine,
// it is the better engine: neural voices AND word-boundary timings.
// Do not wire it in unverified.
//
// Needs on the render machine: Python + `pip install gtts` +
// internet (Google's TTS endpoint). Missing engine = a clear
// install message, never a silent video — the user asked for audio,
// so a silent render would be the bug repeating itself.
import { spawn, spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

export const VOICEOVER_LANG = "en";
export const VOICEOVER_TLD = "co.in";
export const VOICEOVER_GAP_S = 0.3;
export const VOICEOVER_TAIL_S = 0.5;

// Speakable text for a TTS engine: em-dashes and ellipses read
// badly, so they become commas and full stops. The narration lines
// ARE the caption text too, so normalising here keeps captions and
// audio saying the same words.
export function speechText(text) {
  return String(text ?? "")
    .replace(/[—–]/g, ", ")
    .replace(/…/g, ". ")
    .replace(/[""]/g, '"')
    .replace(/['']/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function formatViews(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return null;
  return Math.round(v).toLocaleString("en-IN");
}

function formatScore(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return null;
  return String(Math.round(v * 10) / 10);
}

// The narration: one speakable line per beat of the draft, from
// real fields only. Falls back to the raw script's sentences when
// the draft has no hook/title/numbers at all.
export function buildNarration(draft) {
  const lines = [];
  const hook = speechText(draft?.hook);
  if (hook) lines.push(hook);
  const title = speechText(draft?.title);
  if (title) lines.push(`This is about: ${title}.`);
  const views = formatViews(draft?.views);
  const score = formatScore(draft?.score);
  const page = String(draft?.page ?? "").replace(/^@/, "");
  if (views && score && page) {
    lines.push(`The number behind it: ${views} views, ${score} times the usual for ${page}.`);
  } else if (views) {
    lines.push(`The number behind it: ${views} views.`);
  }
  if (!lines.length) {
    // Fallback: the script's own sentences, at most 6 — only when
    // the draft carries no hook, title or numbers at all.
    const sentences = speechText(draft?.script)
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 6);
    lines.push(...sentences);
  }
  if (draft?.takeaway) {
    const t = speechText(draft.takeaway);
    if (t) lines.push(t);
  } else {
    // No stored takeaway: close on the action, without the
    // "Takeaway:" label — labels read like section headers aloud.
    lines.push("One thing to do today.");
  }
  return lines;
}

// Find a Python that runs on this machine: `python` on Windows,
// `python3` on Linux/macOS, and the `py` launcher on Windows —
// a pythoncore install (e.g. via the Store) often leaves `py`
// working while `python` is not on PATH at all, which is exactly
// how the user's machine is set up. Returns the binary name or null.
export function findPython() {
  for (const bin of ["python", "python3", "py"]) {
    try {
      const res = spawnSync(bin, ["--version"], { stdio: "ignore" });
      if (res.status === 0) return bin;
    } catch {
      // Not this one — try the next.
    }
  }
  return null;
}

export function gttsAvailable(pythonBin = findPython()) {
  if (!pythonBin) return false;
  try {
    const res = spawnSync(pythonBin, ["-c", "import gtts"], { stdio: "ignore" });
    return res.status === 0;
  } catch {
    return false;
  }
}

// The error when the voiceover engine is not runnable on THIS
// machine. Same pattern as render.js ffmpegMissingMessage: only
// what was actually checked, plus the install steps for the machine
// most likely to hit this (Windows).
export function gttsMissingMessage(pythonBin = findPython()) {
  const lines = [
    "AI voiceover needs gTTS (Google text-to-speech), which is not installed on this machine.",
  ];
  if (!pythonBin) {
    lines.push("Python was not found either. Windows: install it with: winget install Python.Python.3.12");
    lines.push("Then close and reopen the terminal and run: pip install gtts");
  } else if (pythonBin === "py") {
    // The `py` launcher works but plain `pip` is not on PATH.
    lines.push(`Python was found via the py launcher, but the gtts package is missing. Install it with: py -m pip install gtts`);
  } else {
    lines.push(`Python was found (${pythonBin}), but the gtts package is missing. Install it with: pip install gtts`);
  }
  lines.push('Then check it with: py -c "import gtts"  (or: python -c "import gtts" / python3 -c "import gtts")');
  lines.push("gTTS also needs internet — it synthesises through Google's TTS endpoint.");
  lines.push("Full steps: docs/LOCAL_SETUP.md, section \"AI voiceover (gTTS)\".");
  return lines.join("\n");
}

function run(cmd, args, { input = null, timeoutMs = 60000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`${cmd} timed out after ${timeoutMs / 1000}s`));
    }, timeoutMs);
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(new Error(`could not run ${cmd}: ${err.message}`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) return resolve({ stdout, stderr });
      reject(new Error(`${cmd} exited with code ${code}: ${stderr.trim().slice(-300) || "(no output)"}`));
    });
    if (input !== null) child.stdin.end(input);
    else child.stdin.end();
  });
}

// Synthesise one narration line to an MP3. Text goes in on stdin
// (no shell quoting, no temp file). Throws with a clear message on
// failure — network trouble to Google's endpoint is the usual one.
export async function synthesizeLine(pythonBin, text, outPath) {
  const script = "import sys; from gtts import gTTS; gTTS(sys.stdin.read(), lang='en', tld='co.in').save(sys.argv[1])";
  await run(pythonBin, ["-c", script, outPath], { input: text, timeoutMs: 60000 });
  return outPath;
}

// Duration of an audio file in seconds, via ffprobe (ships with
// FFmpeg, including the Gyan Windows build).
export function probeDuration(file, ffprobeBin = "ffprobe") {
  const res = spawnSync(ffprobeBin, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], {
    encoding: "utf8",
  });
  if (res.status !== 0) throw new Error(`ffprobe could not read ${file}: ${(res.stderr ?? "").trim().slice(-200)}`);
  const seconds = Number((res.stdout ?? "").trim());
  if (!Number.isFinite(seconds) || seconds <= 0) throw new Error(`ffprobe returned no duration for ${file}`);
  return seconds;
}

// A short silence MP3, for the gaps between lines and the tail.
async function silenceMp3(ffmpegBin, seconds, outPath) {
  await run(ffmpegBin, [
    "-y",
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "anullsrc=r=24000:cl=mono",
    "-t",
    String(seconds),
    "-c:a",
    "libmp3lame",
    "-q:a",
    "4",
    outPath,
  ]);
  return outPath;
}

// Build the full voiceover for a draft: one MP3 per narration line,
// concatenated with short silences, plus a trailing tail so the
// audio runs exactly as long as the video. Returns
// { mp3, lines: [{ text, start, end }], totalS } with line spans
// measured from the real audio, not estimated.
export async function buildVoiceover(draft, workDir, { ffmpeg = "ffmpeg", ffprobe = "ffprobe" } = {}) {
  const pythonBin = findPython();
  if (!gttsAvailable(pythonBin)) throw new Error(gttsMissingMessage(pythonBin));
  const narration = buildNarration(draft);
  if (!narration.length) throw new Error("voiceover: the draft has no speakable text (no hook, title or script)");

  const parts = [];
  const lines = [];
  let t = 0;
  for (let i = 0; i < narration.length; i++) {
    const lineMp3 = join(workDir, `vo-line-${i}.mp3`);
    await synthesizeLine(pythonBin, narration[i], lineMp3);
    const duration = probeDuration(lineMp3, ffprobe);
    lines.push({ text: narration[i], start: Math.round(t * 100) / 100, end: Math.round((t + duration) * 100) / 100 });
    parts.push(lineMp3);
    t += duration;
    if (i < narration.length - 1) {
      const gapMp3 = join(workDir, `vo-gap-${i}.mp3`);
      await silenceMp3(ffmpeg, VOICEOVER_GAP_S, gapMp3);
      parts.push(gapMp3);
      t += VOICEOVER_GAP_S;
    }
  }
  const tailMp3 = join(workDir, "vo-tail.mp3");
  await silenceMp3(ffmpeg, VOICEOVER_TAIL_S, tailMp3);
  parts.push(tailMp3);
  t += VOICEOVER_TAIL_S;

  const listPath = join(workDir, "vo-concat.txt");
  writeFileSync(listPath, parts.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join("\n"));
  const outPath = join(workDir, "voiceover.mp3");
  await run(ffmpeg, ["-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", listPath, "-c", "copy", outPath]);
  return { mp3: outPath, lines, totalS: Math.round(t * 100) / 100 };
}
