# Video from script — how auto-studio turns a draft into a watchable Short

The pipeline, the rules, and the honest limits. This is the
project-side copy of the `video-from-script` skill (see
`~/workspace/custom-skills/video-from-script/SKILL.md` in Muse's
workspace); the code lives in `src/captions.js`,
`src/caption-styles.js`, `src/ass-captions.js` and `src/render.js`.

## The pipeline

```
pick → draft (script + hook) → caption plan → .ass + .srt
     → FFmpeg (demo background + burned captions) → 1080x1920 MP4
     → Preview (real video in the draft card) → approve / post-now
```

1. **Script** (`src/brain.js` `writeScript`): a deterministic
   template outline from the pick's data and the page brain — hook
   first, beats in the middle, payoff at the end. Not finished
   live-AI prose.
2. **Caption plan** (`src/captions.js` `buildCaptionPlan`): the
   script's words spread evenly across the reel's duration,
   grouped into short lines (max 5 words). The hook's words are
   compressed to land inside the first 6 seconds when they would
   otherwise spill past it. Same script + same duration = same plan.
3. **Style** (`src/caption-styles.js`): a named preset (Clean,
   Karaoke, Neon, Hormozi, MrBeast, TikTok, One word) plus
   per-draft overrides — font, size, text/active/outline colours,
   position, animation, case, words per caption. Validated
   (`validateCaptionStyle`): allow-listed fields, ranged numbers,
   hex colours only. Muse suggests one per niche
   (`suggestCaptionStyle` in `src/muse-ai.js`); the user picks.
4. **ASS file** (`src/ass-captions.js` `buildAss`): a full
   1080x1920 ASS file from the plan + resolved style. Words are
   re-grouped 2–4 at a time (break after punctuation or a pause,
   never mid-phrase; a lone trailing word merges back). Each word
   gets its own event slice so the word being spoken lights up in
   the active colour; a quiet part ends the line instead of hanging
   it (slice capped at word end + 0.8s); pop-in words scale up with
   ASS `\t` transforms. The `.srt` is written alongside as the
   plain-text export.
5. **Render** (`src/render.js` `renderDraft`): FFmpeg burns the
   `.ass` into a 1080x1920 H.264 MP4. Background is a generated
   gradient with a slow pan — a placeholder, not footage. Takes
   ~2x realtime. Non-blocking: the API returns 202 and the draft's
   `renderStatus` moves `rendering` → `done`/`failed`.
6. **Preview** (Drafts view): "Preview video" opens the real
   rendered MP4 in a `<video>` player on the draft card — on
   waiting drafts too, so the video is checked BEFORE approving
   for a scheduled post. The caption-style editor sits under the
   player; "Apply style & re-render" saves the style (clearing
   the old render, which was burned with the old style) and
   starts a fresh render.

## Accuracy — what the captions are, and are not

- **Now:** the captions are the script. Word timings are estimated
  by even spread — exact relative to the plan, but the plan is not
  a transcription of audio, because there is no audio: the
  background is a generated gradient with no voice track. The
  words are correct (they are the script's words); the per-word
  timing is an even-spread estimate. The ASS header and the
  caption-plan note say this.
- **For real footage, the accurate order is Neon's** (see
  `docs/NEON_EVIDENCE.md`): (1) the source platform's own
  word-timed captions — YouTube's json3 captions are the most
  accurate on game audio and need no model; (2) a Whisper model
  with `word_timestamps=True` as fallback (large-v3 for Hindi;
  the "turbo" model was dropped by Neon because its captions
  were worse); (3) trim Whisper repeat loops, transliterate
  Hindi speech to Hinglish when the audience reads Roman letters.
- Do not present even-spread timings as ASR timings. When footage
  lands, the caption plan must be replaced by real word timings
  from one of the two sources above before any accuracy claim.

## Style rules

- The default style is Clean (white on a dark box, whole line) —
  the look auto-studio had before styles existed. Changing the
  default would change every existing render; it stays.
- Font sizes are ASS units in our scale: 11 ≈ 70px on a 1920-tall
  frame (libass scales by video_height / 288). Range 8–20.
- Fonts: the editor accepts any installed font family name
  (letters, digits, spaces, hyphens only). Default Arial — present
  on Windows, the machine that renders. If a named font is missing,
  libass falls back silently; the render does not fail.
- A style change always re-renders. There is no "preview the style
  without rendering" — the preview IS the render.

## Future (from Neon, not built yet)

- Real footage as the video track (replacing the demo gradient),
  with the accurate caption sources above.
- Layouts: blurred-fill, full-screen crop, corner overlays, circle
  facecam, side-by-side — the 11-layout model.
- Templates (X post / TikTok hook / Breaking news), background
  card, watermark, credit line, outro ribbon, music bed.
- Trim: change a clip's Start/End and re-cut with subtitles
  moving with the cut.
- Word-level caption editing (edit a word, shift a timing) in the
  editor, with the SRT re-exported.
