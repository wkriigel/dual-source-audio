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
public/app.js        All client logic (~1850 lines, vanilla JS)
public/style.css     All styles — CSS custom properties, no preprocessor
public/manifest.json PWA manifest

server.js            All server logic — endpoints, caching, path safety
roots.json           Audio library config — edit to add drives/folders
state.json           Auto-written player state — do not edit while running
logs/                Runtime diagnostic logs (gapless-debug.jsonl) — gitignored

docs/VISION.md              Purpose, aesthetic direction, priority framework
docs/UX_NOTES.md            Current friction and feature ideas
docs/PLAYER_CONVENTIONS.md  Transport control semantics — READ before changing controls
docs/GAPLESS_PLAYBACK.md    Gapless engine reference — READ before touching deck audio code
docs/DESIGN_GUIDELINES.md   UI design reference — READ before any visual change
docs/MAINTENANCE.md         How to run, configure, add audio roots
docs/HISTORY.md             How the app evolved and why things are the way they are
docs/DOC_GUIDE.md           How the docs themselves are maintained
docs/archive/               Historical documents — reference if you need context on old decisions
assets/references/technics.jpg  Physical reference — Technics M202 cassette deck
```

---

## Architecture

### Server

All endpoints documented in `MAINTENANCE.md`. Key points:
- `roots.json` defines named roots. The client never sees actual disk paths — only root names.
- `/audio` serves with range request support (HTTP 206) — required for iOS seek.
- Metadata and gapless caches persist in `cache.json` across restarts. Album art is cached in memory only.
- All audio/metadata/albumart endpoints validate the resolved path stays within the named root (path traversal protection via `resolveAudioPath`).

### Frontend

Single-page app. Single `AudioContext` with an equal-power crossfader (`gainNodeA` / `gainNodeB`).

**Both decks run the same engine.** Each deck plays via `AudioBufferSourceNode` (`aSource` / `bSource`) → `gainAFade`/`gainBFade` → `gainNodeA`/`gainNodeB` → `analyserA`/`analyserB` → `destination`. This is required for gapless playback and declicking via gain automation. Tracks longer than 10 minutes (which would OOM on iOS during decode) fall back to stream mode: the deck's `<audio>` element (`audioA` / `activeB`) routed through `gainAStream`/`gainBStream`.

All engine functions are shared and take a deck id (`'a'` | `'b'`): `startSource`, `pauseSource`, `fetchAndDecode`, `preloadNextBuffer`, `tryScheduleNext`, `onConcatBoundary`, `seekTo`, `getCurrentTime`. `getDeck(deck)` returns an accessor object over the deck-specific state variables so shared code doesn't branch at every reference.

**CRITICAL:** Because the decks play via `AudioBufferSourceNode`, not `<audio>` elements (except in stream mode), all lifecycle ops must go through `startSource(deck)` / `pauseSource(deck)`. Never call `audioA.play()` / `activeB.play()` etc. directly — outside stream mode the `<audio>` elements have no relationship to what the deck is actually playing. This mistake breaks lock screen resume (and any other path that touches the elements directly).

**Per-deck state variables** (shown for A; B mirrors with `b` prefix):
```
aSource              — live AudioBufferSourceNode (null when paused/stopped)
aBuffer              — decoded AudioBuffer for current track
aNextBuffer          — decoded AudioBuffer for next track (preloaded)
aConcatBoundaryTimer — setTimeout handle for concat-buffer track handoff
aConcatBoundaryTime  — audioCtx time when next track's content begins
aTrackStartTime      — audioCtx.currentTime when current track started (at offset=0)
aPauseOffset         — seconds into track when paused (null if playing)
aDuration            — duration of current buffer
aIsPlaying           — JS-level playing flag
aNextLoadToken       — incremented on each preload request to cancel stale results
aRestorePos          — position to restore on first play after a cold page load
aStreamMode          — true when playing via <audio> element (tracks >10 min)
gainAFade            — GainNode between source and gainNodeA; used for declicking
gainAStream          — equivalent declicking GainNode for stream mode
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

**Lock screen resume routes through the engine:**
The `navigator.mediaSession` 'play' and 'pause' handlers must route through `startSource(deck)` / `pauseSource(deck)` (with a stream-mode branch for long tracks). The handlers once called `activeB.play()` directly, which silently failed — the `<audio>` element had no connection to what the deck was actually playing via Web Audio. Pattern to follow:
```js
// 'play' handler
if (resumeB && bBuffer) startSource('b', bPauseOffset ?? 0, true);
resumeA = false; resumeB = false; // clear flags so visibilitychange doesn't double-resume

// 'pause' handler
if (bIsPlaying) pauseSource('b');
```

**Memory limit (10 min) — stream mode fallback:**
`decodeAudioData` on a 2-hour file OOMs on iOS. Both decks handle this the same way: tracks >600s (duration checked via `/gapless` before download) play in stream mode via the deck's `<audio>` element instead of being decoded (logs `stream_mode_start`). For preloading, a >600s NEXT track is silently skipped (logs `preload_skip_long`) — the transition to/from a stream-mode track has a brief gap, which is acceptable. See `GAPLESS_PLAYBACK.md` → Stream Mode.

---

## Deck Audio Patterns — Follow These

Full gapless architecture lives in `GAPLESS_PLAYBACK.md` — read it before touching deck audio code. The essentials:

**Declicking principle:** `AudioBufferSourceNode` cannot fade — it starts at full amplitude. All audible transitions (play, pause, seek, skip, lock resume) must go through the deck's `gainAFade`/`gainBFade` (or `gainAStream`/`gainBStream` in stream mode). Never start or stop a source without coordinating the gain.

**Fade gain state machine:**
- Playing: `gain = 1`
- Fading out (before stop): `setTargetAtTime(0, t, 0.003)` (exponential, 3ms τ). Stop source at `t + 0.015` (5 τ ≈ silence).
- New source starts after live source: `startAt = now + 0.015`. `setValueAtTime(0, startAt)` + `linearRampToValueAtTime(1, startAt + 0.015)`.
- New source with no live source (fresh play/resume): `setValueAtTime(0, now)` + `linearRampToValueAtTime(1, now + 0.015)`.

**Gapless flow (concat buffer):**
1. `startSource(deck)` → `preloadNextBuffer(deck)` (async, fetches+decodes next track)
2. Once the next buffer is ready, with at least 0.5s remaining, `tryScheduleNext(dk)` concatenates both trimmed tracks into one `AudioBuffer` and hands playback off to it. The current implementation does not blend the track boundary
3. A timer fires `onConcatBoundary` near the boundary — swaps track state vars and UI while audio plays continuously through the join

**Key invariants:** `cancelScheduledValues(t)` in `startSource` cancels pending gain schedules on manual navigation. The concat boundary timer must be cleared whenever the deck's source is replaced. `AudioBufferSourceNode` is one-shot — every seek/resume creates a new node.

**Logging for debugging:** both decks log via `postLog()` → POST `/log` → `logs/gapless-debug.jsonl`. Full event table in `GAPLESS_PLAYBACK.md`. Do not thin this logging out — it is the primary debug tool for on-device failures.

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

## Pending Device Checks (recorded 2026-06-10)

The following changes still need on-device verification:

1. Unified deck engine (`8506656`): cold position restore on Deck 1, lock-screen pause/resume on both decks, long-track stream fallback, and natural gapless transitions. Inspect `logs/gapless-debug.jsonl`.
2. Lock-screen ID3 title/artist display through `updateMediaSession()`.

## Open Items

For full context on each item, see `UX_NOTES.md`. For priority framework, see `VISION.md`.

| Item | Priority | Effort | Notes |
|---|---|---|---|
| Tape reel visuals | High | Large | Proposed feature — replaces rev/cue knobs with reel half-circles that show playback position. See `UX_NOTES.md` for increment plan. |
| Concat buffer memory headroom | Medium | Small–Medium | `tryScheduleNext` holds current + next + concat PCM per deck (~400MB worst case, both decks). Drop standalone buffer refs once the concat owns the audio; consider lowering the 600s stream threshold if iOS crashes appear. |
| Overlay visual polish | Medium | Medium | List rows, icon positioning, summary bar (should be gray, totals only). See `UX_NOTES.md` for specifics. |
| Queue end behavior controls | Medium | Small–Medium | Loop-B toggle + auto-stop-both toggle. Engine defaults exist; expose as buttons. See `UX_NOTES.md` and `PLAYER_CONVENTIONS.md` → Playback Model Controls. |
| Queue: remove individual track | Medium | Small–Medium | Swipe-to-remove on queue items. Clear is currently all-or-nothing. |
| Empty states | Medium | Small | Player screen, queue panel, browser when nothing is loaded. |
| Typography nitpicks | Medium | Small | "Dual Source Audio" too large; Deck labels too close to top. Iterate directly in running app. |
| Position save fallback to localStorage | Low | ~1 hr | Mirror `saveNow()` to localStorage; fall back if server unreachable on load. |
| Meter loop idle behavior | Low | Small | `meterLoop` runs rAF even when both decks are stopped. Pausing it must let meters decay to zero first (don't freeze mid-level). Battery nicety. |
| Button click sounds | Low | Small | Subtle mechanical click on tap via Web Audio. |
| iOS knob noise | Low | Unknown | `@supports` workaround in place. See `HISTORY.md` for all approaches tried. |
| Audio effects (tape hiss/saturation) | Low | Medium | Feature-flagged. Build only after higher-priority items complete. |

---

## Doc Maintenance

When you finish a session that changed something meaningful, run `/doc-checkpoint`. It will walk you through updating these docs so the next session starts with accurate context. See `DOC_GUIDE.md` for the full maintenance protocol.
