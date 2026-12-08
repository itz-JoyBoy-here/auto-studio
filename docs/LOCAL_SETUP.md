# Local setup — picks-studio

Run the project on your own computer in under 2 minutes. No accounts,
no API keys, no database.

## What you need

- **Node.js 18 or newer** — check with `node --version`.
  Download it from <https://nodejs.org> if you don't have it.
- A terminal. That's it — the project has **zero dependencies**, so there
  is nothing to install from the internet.

## FFmpeg for rendering (Windows)

Rendering a draft burns its caption plan into a real 1080x1920 MP4,
and that needs FFmpeg installed **on the machine running the server**.
If it is missing, Render fails with a message that says so plainly
and points back here — it never claims a version exists on some
other machine.

**Option A — winget (easiest):**

```powershell
winget install Gyan.FFmpeg
```

Close and reopen the terminal afterwards, so the new `PATH` entry
takes effect.

**Option B — manual download:**

1. Download a Windows build from <https://ffmpeg.org/download.html>
   (e.g. the gyan.dev "ffmpeg-release-essentials.zip").
2. Unzip it somewhere permanent, e.g. `C:\ffmpeg`.
3. Add `C:\ffmpeg\bin` to your `PATH`: Start → "Edit the system
   environment variables" → Environment Variables → `Path` (under
   your user variables) → New → `C:\ffmpeg\bin` → OK.
4. Close and reopen the terminal.

**Verify (any machine):**

```bash
ffmpeg -version
```

You should see a version line (e.g. `ffmpeg version 8.1.2`). If the
command is still "not recognized" on Windows, the terminal was opened
before the `PATH` change — close it and open a new one. Rendering
does not work until this command works.

## AI voiceover (gTTS)

Every render now narrates the draft with an AI voice, so the video
has audio. The voice is gTTS (Google text-to-speech, Indian
English, free, no API key). It needs Python and the `gtts`
package **on the machine running the server**, plus internet (it
synthesises through Google's TTS endpoint). If it is missing,
Render fails with a message that says so plainly and points back
here — it never renders a silent video as a fallback.

```powershell
# Python first, if `python --version` says it is not recognised:
winget install Python.Python.3.12
# Close and reopen the terminal, then:
pip install gtts
```

If `pip` itself is "not recognized" but `py --version` prints a
version, Python is there — only the launcher is on PATH. Use the
launcher for everything instead:

```powershell
py -m pip install gtts
py -c "import gtts"
```

The server looks for `python`, then `python3`, then the `py`
launcher, in that order — so a `py`-only machine still renders.

**Verify (any machine):**

```bash
python -c "import gtts"
```

No output means it worked. (On Linux/macOS the command is usually
`python3` and `pip3`.) Edge-tts / Microsoft neural voices were
NOT wired in: they could not be verified from the build machine,
and an unverified voice engine is worse than a verified one — see
`src/voiceover.js`.

## Start it

```bash
# 1. Get the code (or clone your fork after publishing to GitHub)
git clone <your-repo-url>
cd picks-studio

# 2. (Optional) install — there are no dependencies yet, so this is a no-op
npm install

# 3. Start the server
npm start
```

You should see:

```
picks-studio running at http://localhost:3000
```

Open **http://localhost:3000** in your browser.

## Use it

1. Click **Run today's picks**. The fixture collector loads the example
   niche data and scores it. You should see:
   - **5.2x** — Why your salary feels smaller every year → **Picked**
   - **4.4x** — The 50/30/20 rule in 30 seconds → **Picked**
   - **3.8x** — The 100-rupee-a-day habit → **Picked**
   - **1.1x** — Budget apps compared → **Skipped**
   - **3.3x** — EMI vs SIP (from @moneymind) → Skipped, because only the
     top 3 picks become drafts
2. Three drafts appear under **Drafts — waiting for your OK**.
3. Click **Approve** or **Reject** on a draft. Approvals build your streak
   (`n/10 approvals in a row` in the status line). A rejection resets the
   streak to 0.
4. **Autopilot** stays locked until 10 approvals in a row. The
   "Switch on autopilot" button is disabled until then — try it, it
   explains why.

## Stop it

Press `Ctrl+C` in the terminal. Your picks, drafts and approval streak are
saved in `data/state.json` (local only, git-ignored) and will be there
next time you start.

**Restarting — or shutting the laptop down — never deletes your
progress.** The state file lives on disk; the server reads it back on
every start. Only deleting the file wipes it (that is what a reset
is). One real limit: the scheduler only runs while the server runs —
if the laptop is off at a posting time (13:00 / 19:30), that slot is
skipped, not back-filled. The drafts stay approved in state; nothing
fires late on its own. So keep the server running across a posting
slot you care about, or approve/post-now by hand.

To reset everything, delete `data/state.json` and restart.

## Development mode

```bash
npm run dev    # restarts the server automatically when you edit src/
npm test       # runs the scoring + autopilot tests (node:test, no framework)
```

## Change the settings

Edit `src/config.js` — pick threshold (default `3.0`), picks per day
(default `3`), posting times, and which collector runs. No other file
needs to change.

## Troubleshooting

| Problem | Fix |
|---|---|
| `node: command not found` | Install Node.js 18+ from nodejs.org, then reopen the terminal |
| `Port 3000 is already in use` | Run with another port: `PORT=4000 npm start`, then open http://localhost:4000 |
| `npm start` says `Could not read package.json` (Windows) | You ran it one folder too high. `git clone` creates a subfolder named after the repo — run `cd auto-studio` first, then `npm start`. The file lives at `auto-studio\package.json`, not next to it. |
| PowerShell says `npm.ps1 cannot be loaded because running scripts is disabled` (Windows) | Run this once in that PowerShell window, then retry: `Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force` |
| Picks page is empty | Click **Run today's picks** first — nothing is picked until a run happens |
| Render fails — "FFmpeg is not installed on this machine" | Install FFmpeg on the machine running the server — see "FFmpeg for rendering (Windows)" above (`winget install Gyan.FFmpeg`), then reopen the terminal and check `ffmpeg -version` |
| A draft shows "No script yet — regenerate" | It was made by an older run, before scripts existed. Click **Regenerate script + captions** on the draft (or restart the server — it repairs stale drafts on boot) |
| Autopilot button does nothing | It's locked until 10 approvals in a row — that is the design, not a bug |
| I want real data, not examples | Add a collector — see `src/collectors/index.js` and the README's "Loosely coupled" section |

## Publishing to GitHub

The repo is already in publish shape: `README.md`, `LICENSE` (MIT),
`.gitignore` (keeps `node_modules/` and local `data/state.json` out),
and no secrets anywhere. To publish:

```bash
git init
git add .
git commit -m "feat: picks-studio v0.1.0 — daily picks, drafts, autopilot gate"
git branch -M main
git remote add origin https://github.com/<you>/picks-studio.git
git push -u origin main
```

Then set the repository URL in `package.json` (`repository.url`).
