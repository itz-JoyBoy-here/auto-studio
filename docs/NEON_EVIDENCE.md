# NeonClipping evidence (REA method) — 2026-12-08

What was checked, what was observed, what was adopted in auto-studio,
and what was deliberately NOT adopted. Read-only analysis: the repo
was read through the GitHub web UI and raw file fetches. Nothing was
cloned, installed, run, or copied. All implementation in auto-studio
is original code written from the observed design.

- Source: https://github.com/iamajmeena/neonclipping
- Commit checked: `e9732583995c924378c3e64bcd3567e19e0bfdf2`
- License: GNU Affero General Public License v3.0 (AGPL-3.0)
- Stars at check time: 3,418 · 91 commits · created 2026-11-19
- Tagline: "Paste a link, get captioned 9:16 clips in ~2 min. Free,
  local, open-source clipping engine (audio-first, YouTube captions,
  local LLM)."
- Files read: `README.md`, `captions.py` (518 lines), `styling.py`
  (809 lines, first 489 + structure), file list.

## Observed (with source)

### Caption styles — README + captions.py
- "Caption styles: GTA Neon, Impact, Clean, Hormozi and MrBeast.
  Word-timed, editable words, SRT export."
- `captions.py` `STYLES` table: style → (rest colour, active colour,
  outline/shadow tags, font size, pop scale %). Values observed:
  gta 72, bold 72, hormozi 84 (pop 112), mrbeast 90 (pop 112),
  karaoke 84 (pop 110), tiktok 70, pill 74, oneword 118 (pop 116),
  cine 54, boxed 64, outlined 76 (pop 108), comic 88 (pop 112).
  Default style: `karaoke`.
- `STYLE_FLAGS`: mixed/lower case per style, `max_words` (oneword: 1,
  anim `one_by_one`), `active_tags`/`rest_tags` (pill), `style:
  'Boxed'` (boxed).
- "Custom captions: installed font family, size, text/active/outline
  colours, words per caption and local saved profiles. Import
  SRT/ASS/WebVTT or paste subtitle text, adjust word timings,
  split/merge and shift captions. Download WebVTT alongside SRT."

### Word grouping + animations — captions.py
- `group_words(words, max_words=4, max_chars=24, gap=0.45)`:
  2–4 word groups; break after punctuation or a pause; never
  mid-phrase; a lone trailing word merges into the previous group
  (4+1 rebalances to 3+2).
- `write(...)` builds a full ASS file (PlayRes 1080x1920, Main +
  Boxed styles, custom font override) and an SRT side by side.
- Animations: `highlight`, `pop_in`, `pop_in_line`, `one_by_one`,
  `build_up`, `full_line`. Highlight = one Dialogue event per word
  slice (word start → next word start, capped at word end + 0.8s so
  a quiet part ends the line instead of hanging it); the newest word
  is in the active colour; pop-in scales the newest word with ASS
  `\t` transforms (`\fscx`/`\fscy` 0→110→100). `full_line` = one
  event per group.
- Position: fixed y (default 1450), centred x, `\pos(540, y)`.

### Caption accuracy — README "Captions: YouTube's own, always"
- "For YouTube links every clip uses YouTube's own word-timed
  captions, in every language. Hindi comes as Devanagari and is
  turned into Hinglish... It is faster than a local speech model
  and, on game audio, clearly more accurate."
- "The local 'Accurate (turbo)' model was removed because its
  captions were worse. The only local model left on purpose is
  Best Hindi (large-v3, slow)."
- `captions_yt.py` parses YouTube's word-timed captions (json3);
  `captions.py` `transcribe()` is the faster-whisper fallback
  (GPU first, CPU fallback, `word_timestamps=True`,
  `vad_filter=True`), with `collapse_repeats` trimming Whisper
  loops and Hinglish transliteration (`translit.py`).

### Preview + re-edit — README
- "One-click Make clips, live progress, clips appear one by one
  with preview and MP4 download."
- "Open My clips → Edit clip. The saved editor includes all 11
  speaker position/shape layouts, a speaker-size slider, editable
  subtitle words, caption style and caption height."
- "Apply to this clip updates the opened clip. Apply to this
  video's clips updates the currently saved clips associated with
  the same source URL."
- "Source download, highlight discovery and speech recognition are
  not repeated. Burned-in captions and framing require encoding a
  new final MP4." (i.e. a style change re-renders.)
- "Trim a saved clip: change Start / End and press Only this clip;
  the clip is cut again from the saved video and the subtitles move
  with the cut."

### Layouts, templates, extras — README + styling.py
- "11 native layouts: camera above/below gameplay, blurred fill,
  full-screen crop, gameplay only, four corner overlays, circle
  facecam and side-by-side. Independent face/game selection and a
  face-size slider. Preview-only platform safe zones."
- "Facecam position presets (top-left, top-right, bottom-left,
  bottom-right, bottom-centre, none)... Or draw the face and
  gameplay boxes yourself in the editor."
- Templates: X post (light/dark), TikTok hook box, Breaking news
  broadcast frame. Background card: blurred copy / colour /
  gradient / own image. Logo/watermark (4 corners, size, opacity),
  credit line, outro ribbon, music bed, six caption animations.
- "Find my facecam": 14 frames, YuNet face model, rejects minimap/HUD.
- Moment scoring: audio-first (loudness jumps vs 2-minute baseline,
  2–4 kHz raised-voice energy, quiet-to-loud transitions) + optical
  flow + local LLM (Ollama) title/hook/score. "Clip an 85-minute
  stream in 97 seconds, 100% locally, with zero API cost."
- Live clipping (chat-spike based, phone remote), Creators
  (auto-clip a streamer), 5-star ratings that adapt ranking
  weights after 8+ rated moments.

## Adopted in auto-studio (2026-12-08)

| Neon idea | auto-studio form |
|---|---|
| Named caption styles table | `src/caption-styles.js`: 7 presets (Clean, Karaoke, Neon, Hormozi, MrBeast, TikTok, One word) with rest/active/outline colours, size, animation, position, case, max words. Sizes rescaled to our ASS units (Neon 72 ≈ our 11). |
| Custom font/size/colours, words per caption | Per-draft `captionStyle` overrides, validated in `validateCaptionStyle` (allow-listed, ranged). |
| Word grouping (2–4, punctuation/pause breaks) | `src/ass-captions.js` `groupWords` — same rules. |
| Per-word highlight events, pop-in scale, quiet-part cap | `buildAss` — highlight / full_line / pop_in / one_by_one. |
| Full .ass + .srt side by side | Render writes `<draft>.ass` (burned in) + `<draft>.srt` (download). |
| Preview before posting | Draft card "Preview video" — the real rendered MP4 in a `<video>` player, on waiting drafts too, so the video is checked BEFORE approving for a scheduled post. |
| Style change re-renders | PATCH caption-style clears the old render; "Apply style & re-render" starts a fresh render. |
| Muse suggests the style | `suggestCaptionStyle` in `src/muse-ai.js` (Finance→Clean, Tech→Neon, Fitness→Karaoke) — a suggestion, never forced. |
| Re-edit without re-downloading | N/A — our drafts have no source footage to re-download; the equivalent is re-render from the stored caption plan, which is what happens. |

## NOT adopted (and why)

- **Real footage / Whisper / YouTube captions.** Neon clips real
  videos; auto-studio has no real footage — renders use a demo
  gradient background. Our word timings are therefore estimated
  (even spread across the script), not transcribed. The accurate
  path for real footage is documented in `docs/VIDEO_FROM_SCRIPT.md`:
  YouTube's own word-timed captions first, Whisper word timestamps
  as fallback. Nothing here claims ASR accuracy we do not have.
- **Layouts / facecam.** No real video frame exists to lay out.
  When real footage lands, the 11-layout model (blurred fill,
  full-screen crop, corner overlays, circle facecam) is the design
  to copy — see "Future" in `docs/VIDEO_FROM_SCRIPT.md`.
- **Templates, watermark, outro, music bed.** Presentation extras;
  not needed for the preview/style job. Listed as future.
- **Live clipping, Creators, chat-spike scoring.** Different product
  surface (live streams); auto-studio picks from recorded pages.
- **Moment scoring from audio.** Our picks score by views ratio
  (Katran model), not audio energy — no audio exists in fixture data.
- **5-star rating learning.** Already exists here as brains that
  learn on approve/reject; Neon's star-rating UI is a different
  control for the same idea.

## Boundary

- No Neon code was copied. The style values (colours, sizes, pop
  scales) are facts observed in a public file and re-expressed in
  our own modules; the grouping/animation rules are described
  mechanisms re-implemented from scratch.
- Neon's numbers (97 s for an 85-minute stream, 187 checks) are
  their measurements on their machine — not ours, not repeated here
  as our claims.
- AGPL-3.0: because our implementation is original and only the
  design was studied, there is no AGPL-covered code in this repo.
  If any Neon file is ever vendored in, the AGPL obligations apply
  and must be honoured then.
