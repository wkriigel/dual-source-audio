# Dual Source Audio — Project Handoff

A summary of what was built, what was learned, and what comes next. Written for a planning or primary agent session to review before continuing work.

---

## What Was Built

A working self-hosted audio webapp running on Windows 11, accessible from iPhone over Tailscale. It plays two independent audio streams simultaneously — an audiobook in Player A and ambient music in Player B.

**It works end-to-end:**
- Browse a library of audio folders from the phone
- Load a folder into Player A (audiobook) or queue one or more into Player B (music)
- Both streams play at the same time with independent volume control
- Lock screen shows media controls, play/pause works from the lock screen
- Unlock the phone — audio state is restored correctly
- Close the app and reopen — players resume from saved position

---

## How It Was Built — The Rung Sequence

The project was de-risked with a deliberate test-first sequence before any real app code was written.

**Rung 1 — iOS dual audio test** (throwaway HTML file, no server)
Validated that iOS Safari can play two audio streams simultaneously. Discovered and solved several iOS-specific Web Audio API behaviors:
- iOS interrupts the `AudioContext` on screen lock (`state → 'interrupted'`). The state value must be captured into a local variable immediately — reading it again returns `'suspended'`.
- Audio elements keep advancing into a dead context after interruption, causing stutter. Fix: auto-pause both elements immediately on interruption.
- iOS auto-resumes audio elements on unlock regardless of JS pause calls. Fix: `visibilitychange → visible` uses a 100ms `setTimeout` to enforce saved intent after iOS fires its auto-resume.
- `navigator.mediaSession.playbackState` must be set explicitly or lock screen controls don't respond.
- `createMediaElementSource` requires same-origin audio. Cross-origin is silent with no error.

**Rung 2 — Tailscale** (networking setup, no code)
Installed Tailscale on Windows and iPhone. Confirmed LTE access to the home machine by MagicDNS hostname.

**Rung 3 — Real server** (Node.js + Express)
Built the full server: `roots.json` config, `/browse` tree navigation, `/files` recursive listing, `/audio` range-request streaming, `/state` persistence. Tested all endpoints over Tailscale on LTE.

**Rung 4 — Full app** (vanilla HTML/CSS/JS frontend)
Built the complete PWA: two player sections, browser panel for navigating the library, queue management for Player B, Media Session API, state save/restore, all iOS audio handling from Rung 1 carried forward.

---

## Architecture Decisions That Diverged From Original Spec

The original spec assumed a single `AUDIO_DIR` env var and flat playlist folders. This was redesigned during the build:

**Original:** `AUDIO_DIR = C:\Music\Audioshelf`, subfolders = playlists (fixed structure)

**Built:** `roots.json` = array of `{ name, path }` roots pointing anywhere on any drive. The app tree-browses down to any depth. "Load" can happen at any level of the folder hierarchy. This supports scattered libraries across multiple drives without moving files.

---

## Current State of the App

*Last updated: 2026-05-22. The app is feature-complete and working end-to-end.*

**Working:**
- Dual audio playback on iOS
- Lock screen controls (play/pause, next/prev)
- Browser panel (navigate roots → folders → files, load at any depth)
- Both players are symmetric queues — multiple albums can be queued in either player
- Queue panel overlay: track list with ID3 titles, artists, durations; smart section headers; Add/Clear
- Track count indicator ("Track X of Y") and queue position display ("X:XX:XX of Y:YY:YY")
- Album art (extracted from embedded ID3/MP4 tags, falls back to cover.jpg/folder.jpg)
- +30s skip button on Player A (audiobook)
- Player B default volume 70%
- Position saving and restore across sessions
- Tailscale remote access over LTE
- PWA (Add to Home Screen on iOS)

**Still to do (see NEXT.md):**
- Position save fallback to localStorage when server unreachable
- Lock screen track title from ID3 tags (currently shows filename)

---

## Files to Read Before Continuing

| File | What it contains |
|---|---|
| `PLAN.md` | Architecture decisions and rationale |
| `RUNG_4_APP.md` | Full app spec (reflects what was built) |
| `NEXT.md` | Prioritized improvement backlog with implementation notes |
| `MAINTENANCE.md` | How to run on Windows, file structure, API reference |

---

## Things That Were Harder Than Expected

- **iOS AudioContext behavior on lock** — required 3 iterations of logging and debugging to fully resolve. The key insight was that `audioCtx.state` changes between reads in the same event handler on iOS. Well documented in `RUNG_1_TEST.md`.
- **iOS auto-resume on unlock** — not well documented anywhere. Discovered empirically via the event log. The 100ms setTimeout override is the fix.
- **Cross-origin audio with Web Audio API** — produces complete silence with no error or console warning. Easy to spend a long time debugging this. Same-origin audio only.

---

## Things That Were Easier Than Expected

- Tailscale setup — worked first try, no firewall issues
- Range request streaming — Express handles it cleanly
- State persistence — flat JSON file is sufficient for a single user
- PWA install on iOS — Add to Home Screen works correctly with the manifest
