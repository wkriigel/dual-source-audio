# Rung 1 — iOS Dual Audio Test

## What This Tests

1. Can iOS Safari play two `<audio>` elements simultaneously?
2. Do lock screen media controls appear and work for a PWA audio stream?

## Why This Comes First

If either of these fails, the project changes significantly:
- If dual audio fails → pivot to single-queue app with position saving only
- If lock screen controls fail → the "feels like an app" experience is degraded; still usable but worth knowing early

---

## What to Build

A single throwaway HTML file. No server needed. You will open it directly in iOS Safari from a local URL or from a simple file share.

The file contains:
- Two `<audio>` elements
- Two play/pause buttons, one per player
- Two volume sliders, one per player
- A status display showing which players are active

This is not part of the final app. It is a test rig only.

---

## Instructions for Claude (VS Code)

Create a file called `test_dual_audio.html` in the project root.

### Requirements

**HTML structure**
- Two independent audio player sections, visually distinct (label them Player A and Player B)
- Each has: a play/pause button, a volume slider (0–1), a status label showing "playing" or "paused"
- Use two different hardcoded audio file URLs for testing (see Testing Setup below)
- A "Play Both" button that triggers play on both players simultaneously

**Audio behavior**
- Each `<audio>` element must have these attributes: `preload="metadata"` — do not autoplay on load
- Volume slider controls only its own player
- Play/pause button toggles only its own player
- No shared state between players

**PWA / lock screen requirements**
Add these to the `<head>`:
```html
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black">
<meta name="viewport" content="width=device-width, initial-scale=1">
```

To get lock screen controls, the page must use the **Media Session API**:
```javascript
if ('mediaSession' in navigator) {
  navigator.mediaSession.metadata = new MediaMetadata({
    title: 'Player A',
    artist: 'Audioshelf Test',
  });
  navigator.mediaSession.setActionHandler('play', () => playerA.play());
  navigator.mediaSession.setActionHandler('pause', () => playerA.pause());
}
```
Note: Media Session API controls one player at a time. Wire it to Player A (the primary/audiobook player). This is expected behavior, not a bug.

**Status display**
Show a visible log at the bottom of the page that appends a timestamped line on each event: play, pause, ended, error — for both players. This helps debug iOS behavior without dev tools.

---

## Testing Setup

You need two audio files accessible by URL to test this. Options:

**Option A (easiest) — Use public audio URLs**
Use any two publicly accessible MP3 URLs. For example, free audio from the Internet Archive or any CDN-hosted MP3. Hardcode these into the HTML for the test.

**Option B — Serve from Windows machine on local network**
If you want to test with your own files:
1. Run a simple Python server in your audio folder:
   ```
   python -m http.server 8080
   ```
2. Find your Windows machine's local IP (run `ipconfig` in Command Prompt, look for IPv4 address)
3. On iPhone (same WiFi), open Safari and go to `http://[your-ip]:8080/yourfile.mp3`

Use Option A first. Switch to Option B only if you want to test your actual file formats (M4B etc).

---

## How to Deploy the Test to iPhone

**Method 1 — AirDrop the HTML file**
- AirDrop `test_dual_audio.html` to your iPhone
- Open it in Safari
- Add to Home Screen (Share → Add to Home Screen)
- Launch from home screen icon (this activates standalone PWA mode)

**Method 2 — Python local server + same WiFi**
```
python -m http.server 8080
```
Open `http://[your-local-ip]:8080/test_dual_audio.html` in iPhone Safari on the same WiFi network.

Use Method 2 — it more closely simulates how the final app will work.

---

## What to Check

Run through this checklist on your iPhone after opening the page:

| Test | Expected | Pass/Fail |
|---|---|---|
| Tap "Play Both" | Both audio streams start | |
| Lock the phone | Audio continues playing | |
| Check lock screen | Media controls visible | |
| Tap pause on lock screen | Player A pauses | |
| Unlock, check status log | Events logged correctly | |
| Adjust volume slider | Only that player's volume changes | |
| Let Player A finish | Note whether Player B keeps playing | |

---

## Outcomes and What They Mean

**Both streams play simultaneously → PASS**
Proceed to Rung 2. Dual player concept is viable.

**Only one stream plays (second is silenced) → FAIL**
iOS is blocking simultaneous audio. Options:
- Research Web Audio API as an alternative (more complex)
- Pivot: single queue, position saving, music and audiobook are separate modes not simultaneous
- The rest of the project is still buildable and valuable — just different

**Lock screen controls appear → PASS**
PWA audio experience works as intended.

**Lock screen controls don't appear → PARTIAL FAIL**
Audio still works, just no lock screen controls. The app is still usable. Note this as a known limitation. iOS PWA audio support has historically been inconsistent — this is a known platform constraint, not a code bug.

---

## Results — PASS

| Test | Result |
|---|---|
| Both streams play simultaneously | PASS |
| Lock screen controls appear | PASS |
| Lock screen play/pause works | PASS |
| Audio continues through lock (without interaction) | PASS — auto-resumes on lock screen tap |
| Stays paused on unlock when paused via lock screen | PASS |

**Architecture used:** Single `AudioContext` with both `<audio>` elements routed through it via `createMediaElementSource`. Each player has its own `GainNode` for independent volume control. An inaudible oscillator (gain 0.00001) keeps the graph active.

**Key iOS behaviors discovered:**
- iOS interrupts the `AudioContext` on screen lock (`state → 'interrupted'`), not just suspends it. The state value must be captured into a local variable immediately — reading `audioCtx.state` a second time in the same handler may return `'suspended'` instead.
- Audio elements keep advancing their position into the dead context after interruption, causing stutter. Fix: auto-pause both elements immediately in `onstatechange` when interrupted/suspended, saving their play/pause state.
- iOS auto-resumes audio elements on unlock regardless of JS pause calls. Fix: `visibilitychange → visible` uses a 100ms `setTimeout` to enforce saved intent after iOS fires its auto-resume.
- `navigator.mediaSession.playbackState` must be set explicitly or lock screen controls are non-functional.
- `createMediaElementSource` requires same-origin audio (or CORS headers). Cross-origin URLs produce silence with no error.

**Proceed to `RUNG_2_TAILSCALE.md`.**
