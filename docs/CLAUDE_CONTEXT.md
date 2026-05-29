# Dual Source Audio — Claude Context

*Read this before touching any code. It tells you what the app is, how it works, what constraints are non-negotiable, and what the established patterns are. Also read `VISION.md` before any significant design or feature decision — it captures purpose, aesthetic direction, and priority framework. For current friction and feature ideas, see `UX_NOTES.md`. For UI decisions, see `DESIGN_GUIDELINES.md`.*

---

## What This App Is

A self-hosted personal webapp that plays two audio queues simultaneously:
- **Player A (Deck 1)** — audiobooks and lectures. Single-item queue; position saved across sessions.
- **Player B (Deck 2)** — background music. Multi-album queue; loops.

Runs as a Node.js server on a Windows 11 home machine. Accessed exclusively from an iPhone via Tailscale MagicDNS as a PWA installed to the home screen. The only client is iOS Safari.

**This is not a native iOS app.** It is a Safari webapp. Do not suggest native wrappers, Swift, React Native, Capacitor, or any approach that requires the App Store. The entire value is that it's a plain webpage served by a plain Node.js server.

---

## Stack

| Layer | Technology |
|---|---|
| Server | Node.js + Express |
| Frontend | Vanilla HTML/CSS/JS — no framework, no build step, no CDN |
| Audio | Web Audio API + `<audio>` elements |
| Networking | Tailscale MagicDNS |
| Persistence | `state.json` flat file on server |
| Metadata | `music-metadata@7` (CommonJS — do NOT upgrade to v8+, it switched to ESM) |

**No React. No TypeScript. No bundler. No npm install for frontend packages.**

---

## File Map

```
public/index.html    App shell + all SVG definitions for knobs
public/app.js        All client logic (~1000 lines, vanilla JS)
public/style.css     All styles — CSS custom properties, no preprocessor
public/manifest.json PWA manifest

server.js            All server logic — endpoints, caching, path safety
roots.json           Audio library config — edit to add drives/folders
state.json           Auto-written player state — do not edit while running

docs/DESIGN_GUIDELINES.md   UI design reference — READ before any visual change
docs/MAINTENANCE.md         How to run, configure, add audio roots
docs/HISTORY.md             How the app evolved and why things are the way they are
docs/archive/               Historical documents — reference if you need context on old decisions
assets/technics.jpg         Physical reference — Technics M202 cassette deck
```

---

## Architecture

### Server

All endpoints documented in `MAINTENANCE.md`. Key points:
- `roots.json` defines named roots. The client never sees actual disk paths — only root names.
- `/audio` serves with range request support (HTTP 206) — required for iOS seek.
- `/metadata` and `/albumart` are cached in memory for the server's lifetime. Server restart clears cache.
- All audio/metadata/albumart endpoints validate the resolved path stays within the named root (path traversal protection via `resolveAudioPath`).

### Frontend

Single-page app. Single `AudioContext` with an equal-power crossfader (`gainNodeA` / `gainNodeB`).

**Player A (Deck 1):** `<audio>` element (`activeA`) → `MediaElementSource` → `gainNodeA` → `analyserA` → `destination`. Standard HTML audio, handles long-form streaming natively.

**Player B (Deck 2):** `AudioBufferSourceNode` (`bSource`) → `gainBFade` → `gainNodeB` → `analyserB` → `destination`. Fully Web Audio API — no `<audio>` element. This is required for gapless playback and declicking via gain automation.

**CRITICAL:** Because Player B uses `AudioBufferSourceNode`, not an `<audio>` element, all Player B lifecycle ops must go through `startBSource()` / `pauseBSource()`. Never call `activeB.play()` / `activeB.pause()` for Player B — `activeB` is an HTML audio element that has no relationship to what Player B is actually playing. This mistake breaks lock screen resume (and any other code path that routes through `activeB`).

**Player B state variables:**
```
bSource         — live AudioBufferSourceNode (null when paused/stopped)
bNextSource     — pre-scheduled next-track node (null if not yet scheduled)
bBuffer         — decoded AudioBuffer for current track
bNextBuffer     — decoded AudioBuffer for next track (preloaded)
bTrackStartTime — audioCtx.currentTime when current track started (at offset=0)
bPauseOffset    — seconds into track when paused (null if playing)
bDuration       — duration of current buffer
bIsPlaying      — JS-level playing flag (mirrors bSource != null while playing)
bNextLoadToken  — incremented on each preload request to cancel stale results
bRestorePos     — position to restore on first play after a cold page load
gainBFade       — GainNode between bSource outputs and gainNodeB; used for declicking
```

**Queue model** (both players symmetric):
```
queue[]       — [{ root, folder, files[], name }]
flatTracks[]  — [{ queueIdx, root, file }]  (flattened)
trackIdx      — index into flatTracks
```

**State save triggers:** pause, track change, seek end, `beforeunload`, and debounced every 5s during playback.

---

## iOS Constraints — Non-Negotiable

These are real behaviors discovered empirically. Do not work around them without understanding why they're there.

**AudioContext interruption on lock:**
iOS sets `audioCtx.state → 'interrupted'` on screen lock. This value is only readable in the same event handler tick — reading it again returns `'suspended'`. Capture it immediately into a local variable. Current code in `initAudioContext()` / the `onstatechange` handler.

**iOS auto-resume on unlock:**
iOS auto-resumes `<audio>` elements on screen unlock regardless of JS pause calls. The fix is `visibilitychange → visible` with a 100ms `setTimeout` that re-enforces saved intent after iOS fires its auto-resume. The `resumeA`/`resumeB` flags track what was playing at lock time.

**Media session `resume()` hang:**
`audioCtx.resume()` can hang indefinitely when called from a locked-screen background context. Always race it against a 500ms timeout: `Promise.race([audioCtx.resume(), new Promise(r => setTimeout(r, 500))])`.

**CSS `:active` stuck on iOS:**
iOS Safari leaves `:active` in effect after the first touch. All tap animation is done via JS pointer events (`pointerdown`/`pointerup`/`pointercancel`) toggling `.btn-tapping` / `.knob-pressed`. Never use CSS `:active` for animation.

**`mix-blend-mode` compositing inside `<button>`:**
SVG elements with `mix-blend-mode` inside `<button>` elements have GPU compositing layers positioned incorrectly on iOS Safari — the element renders offset. Current workaround: `.knob-noise { display: none }` on iOS via `@supports (-webkit-touch-callout: none)`. See `HISTORY.md` for all approaches tried.

**Same-origin audio only:**
`createMediaElementSource` with cross-origin audio is completely silent — no error, no console warning. Audio must be served from the same origin as the page.

**Player B lock screen resume:**
The `navigator.mediaSession` 'play' and 'pause' handlers must explicitly handle Player B via `startBSource()` / `pauseBSource()`. The handlers used to call `activeB.play()` which silently failed — `activeB` is an HTMLAudioElement with no connection to what Player B is actually playing via Web Audio. Pattern to follow:
```js
// 'play' handler
if (resumeB && bBuffer) startBSource(bPauseOffset ?? 0, true);
resumeA = false; resumeB = false; // clear flags so visibilitychange doesn't double-resume

// 'pause' handler
if (bIsPlaying) pauseBSource();
```
The `visibilitychange` handler correctly calls `startBSource` already — the bug was only in the media session handler.

**Player B memory limit (10 min) — preload only:**
`decodeAudioData` on a 2-hour file OOMs on iOS. `preloadNextBBuffer` checks duration via `/gapless` before downloading the audio file — if the NEXT track is >600s, preload is silently skipped (logs `preload_skip_long`). The transition to that track will have a brief gap, which is acceptable. Directly playing a long track (as the current track) is always attempted — `playTrackB` tries and shows `"Load failed"` if decode fails. Long tracks are better suited to Player A (streaming `<audio>` element), but Player B will attempt them.

---

## Player B Audio Patterns — Follow These

**Declicking principle:** `AudioBufferSourceNode` cannot fade — it starts at full amplitude. All audible transitions (play, pause, seek, skip, lock resume) must go through `gainBFade`. Never start or stop a source without coordinating the gain.

**`gainBFade` gain state machine:**
- Playing: `gainBFade.gain = 1`
- Fading out (before stop): `setTargetAtTime(0, t, 0.003)` (exponential, 3ms τ). Stop source at `t + 0.015` (5 τ ≈ silence).
- New source starts after live source: `startAt = now + 0.015`. `setValueAtTime(0, startAt)` + `linearRampToValueAtTime(1, startAt + 0.015)`.
- New source with no live source (fresh play/resume): `setValueAtTime(0, now)` + `linearRampToValueAtTime(1, now + 0.015)`.
- Pre-scheduled gapless crossfade: schedule `1→0` over 15ms ending at `endTime`, then `0→1` over 15ms starting at `endTime`. Masks waveform discontinuity at CBR MP3 track boundaries.

**Gapless flow:**
1. `startBSource` → `preloadNextBBuffer` (async, fetches+decodes next track)
2. `preloadNextBBuffer` → `tryScheduleNext` when buffer ready
3. `tryScheduleNext` schedules crossfade gain on `gainBFade` + `bNextSource.start(endTime)`
4. `onBSourceEnded` fires → if `bNextSource` exists: swap state vars without touching gain (`gapless_swap`); else `advanceB()`

**Key invariant:** `cancelScheduledValues(t)` in `startBSource` cancels the pre-scheduled crossfade when the user manually navigates. This is correct — the crossfade is only valid for the pre-scheduled source, which is canceled too.

**`AudioBufferSourceNode` one-shot:** Once started, cannot be paused or restarted. For seek/pause: stop the old node (via gain fade + `stop(t+0.015)`), create a new node. Every seek creates a new source.

**Logging for debugging:** Player B has detailed client-side logging via `postLog()` → POST `/log` → `logs/gapless-debug.jsonl`. Events to look for when debugging:

| Event | Meaning |
|---|---|
| `btn_click` | Button fired — check `ctxState`, `bIsPlaying`, `bBuffer` |
| `track_started` | `startBSource` completed — check `hadSource`, `startAt`, `ctxState` |
| `pause_b` | `pauseBSource` called — check `position`, `ctxState` |
| `ctx_state_change` | AudioContext interrupted/suspended (lock screen) |
| `visibility_change` | Screen lock/unlock — check `resumeB`, `bBuffer`, `bPauseOffset` |
| `mediasession_play` | Lock screen play pressed — check `resumeB`, `bBuffer` |
| `next_scheduled` | Pre-scheduled source created for gapless |
| `gapless_swap` | Natural track transition completed gaplessly |
| `ended_fired` | Source ended — `delta` is how late vs expected (should be <5ms) |
| `preload_skip_long` | Next track >10 min, preload silently skipped |

---

## UI Patterns — Follow These

**Button animation:** Press class added on `pointerdown`, removed on `pointerup`/`pointercancel`. Press: `60ms ease-out`. Return: `220ms cubic-bezier(0.65, 0, 1, 1)` — the flat start of this curve creates ~80ms perceptual dwell at bottom before snap-back. Full spec in `DESIGN_GUIDELINES.md`.

**Knob animation:** Small rev/cue knobs rotate via SVG `transform` attribute (`rotate(angle, cx, cy)`) — not CSS transforms. CSS transforms on filtered SVG elements with `mix-blend-mode` are unreliable on iOS. The center coordinates `(52, 48)` are the knob circle center in the `104×104` viewBox.

**Player button state machine:** Three states (`playing`, `paused`, `idle`) managed by `setPlayerButtons(player, state)`. Play latches, pause latches, stop always lands in `idle`. The `stopFlagA/B` boolean exists because iOS fires the `pause` event asynchronously — setting state in the same tick as `pause()` gets overwritten when the event fires. Full table in `DESIGN_GUIDELINES.md`.

**New interactive controls:** Use `.btn-tapping` + pointer events for buttons. Use `.knob-pressed` for knob-style elements. See `DESIGN_GUIDELINES.md` → Tap animation system.

---

## Browser Support

**Primary target: iOS Safari.** All behavior must be correct on iPhone Safari. This is the only client that matters for functionality.

**Desktop browsers: take easy wins, don't chase compatibility.** Safari on macOS shares the WebKit engine and is a good development target. Firefox and Chrome on desktop are acceptable for CSS layout iteration but do not simulate iOS audio, touch, or platform events accurately. If a desktop-browser fix is a one-liner, do it. If it requires branching logic or workarounds, skip it.

**Never sacrifice iOS correctness for desktop compatibility.**

---

## Testing Workflow

**Tier 1 — Visual/CSS iteration:** Safari on macOS (Tailscale or local network). Full WebKit DevTools. Good enough for layout, typography, and non-audio interaction work.

**Tier 2 — iOS-specific behavior:** iPhone connected to Mac via USB → Safari → Develop menu → device → page. Full remote Web Inspector. Use for suspected platform bugs, pointer event behavior, and visual polish verification.

**Tier 3 — Audio and lock screen:** iPhone directly over Tailscale. Required for AudioContext behavior, lock/unlock transitions, background audio, and final checks before committing a feature.

**On-device inspection without USB:** Load `http://audio-host.<tailnet>.ts.net:8080?debug=1` in iPhone Safari. Eruda floating DevTools panel appears — console, DOM, network. Served from `/eruda.js` (node_modules, dev only). Never loads in production (requires explicit `?debug=1`).

---

## Working Method

**One change at a time.** Test before making the next change. The Framework7 experiment failed specifically because a large batch of changes accumulated before being tested on device — by the time bugs appeared, six failure modes were interacting. See `HISTORY.md`.

**Incremental by default.** A bug fix doesn't need surrounding cleanup. A new feature doesn't need abstraction for future requirements that don't exist yet.

**No comments explaining what code does.** Only add a comment when the WHY is non-obvious — a constraint, a workaround, a subtle invariant. The iOS AudioContext and `stopFlagA/B` comments stay because the behavior they explain is genuinely surprising.

---

## Open Items (as of 2026-05-24)

For full context on each item, see `UX_NOTES.md`. For priority framework, see `VISION.md`.

**The first two items below are v2 prerequisites — do these before any feature work.**

| Item | Priority | Effort | Notes |
|---|---|---|---|
| Set up git | V2 First | Trivial | No version control exists. Required before experimental work like tape reels — enables safe rollback. Initialize repo, make initial commit, establish commit discipline. |
| Debug setup conversation | V2 First | Conversation | Understand and optimize the current device testing loop — how code changes get to the phone, how fast, and how to inspect elements on iOS. Critical for visual iteration work. Needs a dedicated conversation to assess what's possible and set up the workflow. |
| Tape reel visuals | High | Large | Proposed feature — replaces rev/cue knobs with reel half-circles that show playback position. See `UX_NOTES.md` for increment plan. |
| Overlay transitions | Medium | Small–Medium | Open/close is jarring. Directional animation needed — not fade. See `UX_NOTES.md` for design direction. |
| Overlay visual polish | Medium | Medium | Title bar, list rows, icon positioning, summary bar. See `UX_NOTES.md` for specifics. |
| Empty states | Medium | Small | Player screen, queue panel, browser when nothing is loaded. |
| Typography nitpicks | Medium | Small | "Dual Source Audio" too large; Deck labels too close to top. Iterate directly in running app. |
| Lock screen title from ID3 tags | Low | ~10 min | Check `metaCache` in `updateMediaSession()` for `title` field. |
| Position save fallback to localStorage | Low | ~1 hr | Mirror `saveNow()` to localStorage; fall back if server unreachable on load. |
| Button click sounds | Low | Small | Subtle mechanical click on tap via Web Audio. |
| iOS knob noise | Low | Unknown | `@supports` workaround in place. See `HISTORY.md` for all approaches tried. |
| Audio effects (tape hiss/saturation) | Low | Medium | Feature-flagged. Build only after higher-priority items complete. |

---

## Doc Maintenance

When you finish a session that changed something meaningful, run `/doc-checkpoint`. It will walk you through updating these docs so the next session starts with accurate context. See `DOC_GUIDE.md` for the full maintenance protocol.
