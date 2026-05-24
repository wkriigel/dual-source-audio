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

Single-page app. Two `<audio>` elements routed through a single `AudioContext` via `MediaElementSource → GainNode → destination`. The mix crossfader controls relative gain between the two GainNodes using equal-power curves.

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
