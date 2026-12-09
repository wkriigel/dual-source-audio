# Dual Source Audio — Development History

*A record of how the app was built, what was tried, what failed, and why things ended up the way they did. Not a changelog — a story with context.*

---

## The Idea

The use case is specific: listening to audiobooks while playing background music simultaneously. Two independent queues, independent volume, the audiobook always in your ear and music underneath it. No existing app handled this well — most audio apps fight each other for the audio session, and the ones that don't require complicated workarounds on iOS.

The answer was a self-hosted webapp running on a Windows 11 home machine, accessed from an iPhone over Tailscale as a PWA. No App Store. No subscriptions. No cloud. Just a Node.js server on the home machine and Safari on the phone.

---

## Phase 1 — De-risking Before Building (The Rung Sequence)

The project started with a deliberate test-first strategy: before writing any real app code, validate every assumption that could kill the project. Three "rungs" were climbed in order.

**Rung 1: Can iOS Safari actually play two audio streams at once?**

This was the existential question. The answer is yes — but with a collection of iOS-specific behaviors that are not well documented anywhere and have to be discovered empirically:

- iOS interrupts the `AudioContext` on screen lock, setting `state → 'interrupted'`. That value is only readable *in the same tick* — reading it again returns `'suspended'`. You have to capture it immediately into a local variable.
- After lock-screen interruption, audio elements keep advancing into the dead context, causing stutter. The fix is auto-pausing both elements immediately on interruption.
- iOS auto-resumes audio elements on unlock regardless of what JS tells them. If you just set `paused = true`, iOS overrides it on unlock. The fix is a 100ms `setTimeout` on `visibilitychange → visible` that re-enforces saved intent after iOS fires its auto-resume.
- `navigator.mediaSession.playbackState` must be set explicitly or lock screen controls don't respond at all.
- `createMediaElementSource` requires same-origin audio. Cross-origin audio is completely silent with no error or console warning — easy to spend a long time debugging.

These findings lived in `RUNG_1_TEST.md` and are now distilled into `CLAUDE_CONTEXT.md`. They're genuinely hard-won; none of this is in the MDN docs.

**Rung 2: Tailscale**

Networking setup. Installed Tailscale on both Windows and iPhone. Confirmed LTE access by MagicDNS hostname. Worked first try.

**Rung 3: Real server**

Built the full Node.js/Express server with: `roots.json` multi-root config, `/browse` tree navigation, `/files` recursive listing, `/audio` range-request streaming, `/metadata` and `/albumart` with in-memory caching, `/state` persistence. All tested over Tailscale on LTE.

The original spec assumed a single `AUDIO_DIR` env var pointing at a flat playlist folder. During Rung 3 this was redesigned to the `roots.json` approach — an array of named roots that can point anywhere on any drive. The client never sees actual disk paths. This turned out to be the right call: the audio library is scattered across drives and folders in ways that don't fit a fixed structure.

---

## Phase 2 — First App: Dark Minimal UI

The first real app had a clean dark UI — dark surfaces, iOS-standard sizing and spacing, basic controls. Two player cards in a column with queue panels as overlays. Everything worked.

**The Framework7 Experiment**

At some point the idea came up to use Framework7 for iOS-standard components. This was attempted and fully reverted. The failure was instructive:

- F7 icons are a web font loaded from CDN. When the font fails to load, raw text renders instead — clipped by button width. "backward_end_fill" showed as "bac". Unicode entities always work.
- F7's layout system assumes a full `view > page` hierarchy. Using F7 components inside a non-F7 page caused iOS layering bugs where elements became unclickable.
- F7's sheet modal is not `display: flex` by default. Making the queue panel scroll required multiple `!important` overrides — fighting the framework rather than using it.
- F7 range sliders add a wrapper div around the input, creating an API split between the F7 abstraction and the DOM.
- F7's async event model (`once('closed', fn)`) hid sequencing bugs where the browser overlay never opened.

The real failure was process: all changes went in as a single large batch and were handed over for testing. By the time bugs appeared on the actual device, six failure modes were interacting with no clear starting point. **The lesson embedded permanently in the project's working method: one change at a time, test on device before proceeding. Never accumulate more than one untested change.**

The F7 session did produce some things worth keeping: the `/albumart` server endpoint (embedded art + cover.jpg fallback), the metadata prefetch pipeline, smart section headers (Album · Artist deduplication), and the queue total duration display.

---

## Phase 3 — Reskin to Cassette Deck Aesthetic

The dark minimal UI was fully replaced with a design inspired by the Technics M202 dual cassette deck. Reference image: `assets/references/technics.jpg`.

The design principle: a physical, precision-manufactured device. Subtlety — texture and depth should be felt rather than seen. Every decision reinforces the impression of something made from aluminum and steel, not rendered on a screen.

**What was built:**
- Four-section layout: header → Player A → center controls → Player B
- Tape bay with textured gray gradient and inset shadows creating a recessed well
- Small SVG knobs (rev/cue) on the tape bay sides with radial gradients, fractalNoise texture, and mechanical rotation animation
- Decorative grill bars doubling as functional seek/progress bars
- Physical button construction: layered stacks (outer shell, color fade bar, color pure bar, top edge, cream face, bottom edge) creating real depth
- Center controls section with large mix knob and dark display screen

**The button animation system:**
CSS `:active` was unusable — iOS Safari leaves it stuck on first touch. All tap animation is driven by JS pointer events (`pointerdown`/`pointerup`/`pointercancel`) toggling `.btn-tapping`. The timing curve for button return is `cubic-bezier(0.65, 0, 1, 1)` — strong ease-in that creates ~80ms perceptual dwell at the bottom before the button snaps back. This eliminates the need for a separate "latch in the middle" step.

**The knob noise issue (iOS Safari):**
The fractalNoise texture on the knobs uses `mix-blend-mode: overlay` on an SVG circle. On iOS Safari, this creates GPU compositing layers that are positioned incorrectly when inside a `<button>` element — the noise circle renders offset from the knob center. Six approaches were tried (CSS transform-origin, SVG attribute transforms, filterUnits changes, isolation: isolate, baked filter, removing mix-blend-mode entirely) and none resolved it. Current workaround: `@supports (-webkit-touch-callout: none) { .knob-noise { display: none; } }` — the noise is hidden on iOS Safari only. The knobs still look good without it; the radial gradient and rotating label text carry the visual weight.

---

## Phase 4 — Mix Engine

The center section was redesigned from a volume control model to a DJ-style mix model.

**Why:** iOS Safari doesn't provide reliable JS access to system hardware volume. The volume sliders in the original design were therefore limited in what they could actually control. More importantly, the real use case (audiobook + background music) maps naturally to a crossfader: one knob that adjusts the balance between the two decks, not two independent sliders.

**What changed:**
- The two horizontal bars in the display became live per-deck RMS meters with peak hold — showing signal activity rather than user-set volume
- The center knob became the mix crossfader: ±135° from center, equal-power crossfade, full left = Deck 1 only, full right = Deck 2 only
- Meter display: white zone (normal, 0–55%), orange zone (hot, 55–100%), peak sliver with yellow accent when gain-capped, segment overlay mimicking VU meter vertical dividers
- The old volume slider code (`.vol-track`, `.vol-seg-*`, `updateVolBarVisual()`) was fully removed

---

## Phase 5 — Codebase Cleanup (2026-05-24)

After the feature phases, a comprehensive cleanup pass:

**Dead code removed:**
- `btnPlayBoth`, `updatePlayBothBtn()` — a "play both" button that was hidden and never surfaced in the UI
- `timeA`, `durA`, `timeB`, `durB` DOM refs — hidden spans for time display, replaced by the display screen
- ~70 lines of dead CSS for the old `.vol-track` volume bar system
- Duplicate CSS utility class (`.dcd-hidden` was identical to `.hidden`)
- Unused design tokens (`--header-bg`, `--btn-labels-bg`, `--btn-actions-bg`)
- Merged `--brand-color` and `--product-color` (both `#646464`, both used, one was redundant)
- Stale comments and dead `id` attributes on HTML elements

**Naming fixed:**
- `btn-a-skip` → `btn-a-cue` (the button's label is "cue", had been named "skip" from an earlier iteration)

**File structure reorganized:**
- `docs/` created for reference material
- `assets/` created for images (design iterations, Technics reference)
- `docs/archive/` for historical documents
- Deleted: `test_dual_audio.html`, temp files, `ios-wrapper/` (an abortive attempt at a native iOS wrapper — this app is intentionally a Safari webapp, not a native app), `figma-make-output/` (a React/shadcn scaffold auto-generated by Figma Make, no connection to the actual vanilla JS project)

---

## Phase 6 — Dual-Panel Overlay Sheet (2026-05-25)

The two-stacked-modal flow (queue panel opening a browser on top of it) was replaced with a single overlay sheet holding both panels side by side — queue anchored left, browser anchored right, each 80% wide, overlapping in the middle. Tapping the peeking strip of the unfocused panel switches focus; a small "nudge" animation and directional shadows communicate which panel is on top. Panels slide in from their respective edges and the shared footer slides up from below, addressing the "floating, untethered" feeling of the old modals. A two-tap guard (`queueWasFocusedAtPointerDown`) prevents a focus-switching tap from also activating a track row. Full spec in `DESIGN_GUIDELINES.md` → Overlay Screens.

## Phase 7 — Gapless Playback and the Unified Deck Engine (2026-05 → 2026-06)

The longest technical arc of the project: making track transitions on background-music queues truly gapless on iOS Safari.

The journey mattered as much as the destination. The first approach — pre-scheduling a second `AudioBufferSourceNode` at the current track's end time — was correct per the Web Audio spec but defeated by iOS WebKit, which emits a hardware-level click whenever a scheduled `start()` fires, below the reach of any gain automation. The fix that finally worked sidesteps scheduling entirely: build one concatenated `AudioBuffer` containing the current and next track with a 64-sample equal-power overlap-add blend at the join, and let it play continuously through the boundary. Encoder silence (LAME delay/padding) is trimmed per-track using server metadata, a client-side LAME header parser, and a heuristic PCM scan as fallback. A diagnostic logging pipeline (`postLog` → `/log` → `logs/gapless-debug.jsonl`) was built to debug all of this on-device and is now a permanent fixture. Details and rejected approaches in `GAPLESS_PLAYBACK.md`.

Player A was then converted from its plain `<audio>` element to the same engine, and the two implementations were merged into shared per-deck functions (`startSource(deck)`, `pauseSource(deck)`, etc.) with a `getDeck()` accessor over per-deck state variables. The unified implementation concatenated trimmed tracks directly, removing the earlier 64-sample overlap blend (`8506656`). The recorded follow-up still called for device verification. Both decks fall back to `<audio>` stream mode for tracks over 10 minutes that would OOM during decode on iOS. Along the way the track strip gained a marquee for long titles, and the server learned `.aac`/`.wav`/`.flac`.

Open items now live exclusively in `CLAUDE_CONTEXT.md` → Open Items.
