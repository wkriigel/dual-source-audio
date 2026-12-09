# Dual Source Audio — Design Guidelines

## Philosophy

This UI is modeled on a vintage dual-cassette deck (reference: Technics M202). Every design decision should reinforce the impression of a physical, precision-manufactured device. The key principle is **subtlety**: texture and depth should be felt rather than seen, and never compete with the content.

---

## Color Palette

All tokens are defined in `:root` in `style.css`.

### Player chrome
| Token | Value | Usage |
|---|---|---|
| `--bg` | `#f0e7e8` | Page background between sections |
| `--tape-bg` | `#969293` | Tape bay mid-gray |
| `--cover-bg` | `#474747` | Cover art area, track strip border |
| `--track-text` | `#ff8d28` | Track title text, accent throughout |
| `--grill-bar` | `#b1b1b1` | Decorative grill bars |
| `--grill-hi` | `#c8c7c7` | Grill gap / highlight |

### Button zone (player)
| Element | Value |
|---|---|
| Labels row background | `linear-gradient(180deg, #ffffff 0%, #f5f5f5 100%)` |
| Actions row background | `linear-gradient(180deg, #fbfbf9 0%, #eeeceb 100%)` |
| Button outer shell | `#1e1e1e` |
| Button body | `#93969d` |
| Button top edge | `#ccc` |
| Button face | `linear-gradient(180deg, #f0edf1 0%, #e0dce1 100%)` |
| Button bottom edge | `#93969d` |

### Header
Matches the button bar palette — light cream-gray, not a separate dark plate.
- Background: `linear-gradient(180deg, #f8f6f7 0%, #eeeceb 42%, #e8e5e7 100%)`
- Border bottom: `#c8c5c7`

### Center / Display
| Token | Value | Usage |
|---|---|---|
| `--center-bg` | `#f4ebec` | Center section background |
| `--display-bg` | `#0d1017` | Dark screen background |
| `--display-text` | `#e4e4e4` | Display stats |
| `--display-accent` | `#ff8d28` | Queue time readout |

### Overlay (queue panel / browser)
| Token | Value | Usage |
|---|---|---|
| `--surface` | `#f4ebee` | Overlay body |
| `--nav-bg` | `#9b999a` | Overlay navbar — kept medium gray to distinguish overlay context |
| Action bar | `linear-gradient(180deg, #eeeceb 0%, #e0dedf 100%)` | Harmonizes with player button zone |
| Action labels | `linear-gradient(180deg, #ffffff 0%, #f5f5f5 100%)` | Matches player btn-labels exactly |

---

## Typography

- **Base scale**: `--ts: clamp(9px, 2.8vw, 22px)` — single variable scales all player text.
- **Font**: `system-ui, -apple-system, "Segoe UI", sans-serif` throughout.
- **Brand name** ("Audio Solutions Int."): Georgia serif, `1.0× --ts`, letter-spacing `-0.09em`.
- **Product label** ("dual source audio"): `0.88× --ts`, weight 600, tracking `0.1em`, `opacity: 50%`. Decorated with double-bar side markers (inner + outer `::before/after` pseudo-elements, `2px solid var(--brand-color)`). Lowercase.
- **Labels / knob text**: `0.85× --ts`, weight 600, tracking `0.1em`, lowercase.
- **Deck labels**: `0.7× --ts`, weight 700, uppercase, tracking `0.1em`, `opacity: 0.6`.
- **Track strip**: `--ts`, weight 600, tracking `0.1em`, color `--track-text` (orange).
- **Display**: `0.85× --ts`, weight 600, tabular numerals.

---

## Knobs

### Small knobs (rev −30 / cue +30)
- SVG viewBox `0 0 104 104`, circle at `cx=52 cy=48 r=36.5`
- Stroke: `#676767`, `stroke-width=7`
- Face fill: subtle radial gradient (`cx=42% cy=36% r=55%`): `#e1dfdf → #d7d5d5 → #cfcdcd` — ±7 luminance points from base, not more
- Noise texture overlay: `feTurbulence fractalNoise`, `baseFrequency` (currently `0.5`), `numOctaves=27`, desaturated via `feColorMatrix`, clipped to `r=32` (inside stroke inner edge at r=33), blended `mix-blend-mode: overlay` at `opacity=1`
- Rotation feedback: JS `pointerdown`/`pointerup`/`pointercancel` toggle `.knob-pressed` (not CSS `:active` — iOS Safari leaves `:active` stuck on first touch)
  - Both `.knob-noise` and `.knob-label-text` rotate together via SVG `transform` attribute: `rotate(angle, 52, 48)` — the `(52, 48)` center coords are unambiguous in the 104×104 viewBox. CSS transforms on filtered SVG elements with `mix-blend-mode` are unreliable on iOS Safari.
  - Rev (−30) buttons carry class `knob-rev` → rotate to **−75°** (~9:30 position)
  - Cue (+30) buttons carry class `knob-fwd` → rotate to **+75°** (~2:30 position)
  - Press: `0.14s ease-out` (quick flick); return: `1.1s cubic-bezier(0.22, 1, 0.36, 1)` — spring-return, starts fast at peak deflection and decelerates to rest

### Large mix knob
- SVG viewBox `0 0 261 261`, circle at `cx=130.5 cy=126.5 r=112`
- Same face gradient proportionally: `cx=40% cy=34% r=58%`
- Noise: `baseFrequency=1.7`, `numOctaves=3`, clipped to `r=106`, same blend
- Pointer line rotates via SVG `transform` attribute (set by JS). Noise circle rotates via CSS `style.transform = rotate(Ndeg)` with `transform-box: fill-box; transform-origin: center` on `#level-knob-noise` — this is the large knob only; the small knobs use SVG attribute transforms instead.
- Mix range: ±135° from center (−135° = full A, +135° = full B)

**Key constraint**: keep radial gradient stops within ±7–8 luminance points of the base `#D9D9D9`. Beyond that it reads as plastic, not metal.

---

## Grill / Progress Bar

Three horizontal bars between tape bay and button zone:
- Container: `gap: 2px; padding: 1px 0` — tight, not heavy
- Decorative bars: `height: 6px`, color `--grill-bar` with `--grill-hi` gap color
- Middle bar: functional progress/seek — elapsed (white), sliver (orange), remaining (dark)
- Segment dividers on meters: `repeating-linear-gradient(90deg, transparent 4px, rgba(13,16,23,0.38) 6px)` — 2px gap for consistent rendering across widths

---

## RMS Meters

- Two horizontal bars in the center display, one per deck
- White zone (normal): 0–55% of bar width (`min(var(--mr), 0.55)`)
- Orange zone (hot): 55–100% — visible during normal playback
- Peak sliver: `calc(var(--ts) * 0.55)` wide, orange, with yellow accent when gain-capped
- Segment overlay: `::after` pseudo-element with `repeating-linear-gradient`, 4px lit / 2px dark, `rgba(13,16,23,0.38)` gaps — Technics VU meter aesthetic
- Peak transitions with `200ms ease` for the color change

---

## Cover Art

- Dark background `#474747` behind art
- Track strip: `var(--display-bg)` (`#0d1017`) solid background, orange title text `var(--track-text)`, `min-height: 1.8× --ts`
- Vignette (`cover-inset`): two-layer inset box-shadow
  - Bottom-heavy: `inset 0 -10px 22px 8px rgba(100,97,97,0.34)` — pools toward track strip
  - Perimeter: `inset 0 0 12px 4px rgba(100,97,97,0.14)` — soft edge treatment
- Border: `3px solid var(--cover-bg)` on container; track strip bottom border `2px solid var(--cover-bg)`

**Square art layout**: Art is absolutely positioned, centered horizontally, square (`aspect-ratio: 1`), height-driven:
- `height: calc(100% - var(--ts) * 1.8)` — fills available space above track strip
- `width: auto; max-width: 100%` — square derived from height; `max-width` guards against overflow
- `bottom: calc(var(--ts) * 1.8)` — flush with track strip top (matches `min-height`)
- Track strip has `z-index: 1` so it always renders above art regardless of overlap
- Dark `--cover-bg` background shows above and beside the art in portrait layout

**Key constraint**: the vignette should feel like natural light fall-off (top-lit), not a uniform fog. The bottom shadow is ~2.5× stronger than the perimeter shadow.

---

## Track Strip / Marquee

The track strip is a dark display-style bar at the bottom of each cover art area, matching the RMS display aesthetic: `var(--display-bg)` background, `var(--track-text)` orange, `text-shadow: 0 0 8px rgba(255,141,40,0.45)` glow. Font `0.85× --ts`, weight 600, tracking `0.1em`.

### Marquee scrolling

When the title overflows the strip, a seamless continuous ticker activates. The `::after` pseudo-element duplicates the text with a ♪ separator (`"      ♪      " attr(data-text)`) so the animation loops invisibly — the transform shifts by exactly one content unit (text + separator width) and restarts from the same visual position.

**Timing:** 20% of the cycle is a static pause at the start; 80% is a scroll segment with `ease-in-out` — slow departure, accelerating mid-scroll, slow arrival (train feel). Speed target ~50px/s for the scroll portion: `duration = max(5s, shiftPx / 40)`.

**Measurement:** JS measures `scrollWidth` before and after adding `.marquee-active` to get exact shift. If the browser returns a stale value (no reflow of `::after`), fallback is `textPx + 24`.

### Play-once vs. loop state machine

| State | Flag | Trigger |
|---|---|---|
| Stopped | — | Clear queue; text too short to overflow |
| Playing once | `_marqueeOnce = true` | Auto-start: app load, new track, queue add |
| Looping | `_marqueeOnce = false` | User tap while stopped or once |
| Stopping | `_marqueeStopping = true` | User tap while looping |

Stop (both once and user-stopping) fires on `animationiteration` — always at a clean cycle boundary so the text snaps back to position 0 invisibly.

**Tap toggle (`toggleMarquee`):**
- Stopped → start looping
- Once → upgrade to loop seamlessly (clear `_marqueeOnce`, animation keeps going)
- Looping → schedule stop at cycle end (add `.marquee-stopping`, dims text to `opacity: 0.8`)
- Stopping → cancel stop

`updateMarquee(el, once=true)` always resets all flags and restarts. Call with `once=false` to start in loop mode directly (tap-to-start path). The `_marqueeIterHandler` property stores the active `animationiteration` listener so it can be removed on restart.

---

## Tape Bay

- Background: `linear-gradient(180deg, #a5a1a3 0%, #969293 46%, #878385 100%)`
- Inset shadows: `inset 0 2px 0 rgba(255,255,255,0.28), inset 0 -2px 0 rgba(60,58,62,0.32)` — creates recessed well quality
- Bottom border: `1px solid #7a777a`
- Deck labels ("Deck 1" / "Deck 2"): absolute-positioned at top-center of left tape-side panel, above the rev knob

---

## Buttons

- Six per deck: browse (blue), prev/next (purple), play (green), stop (orange), pause (yellow)
- Construction: outer shell → color fade layer → color pure layer → top edge → face → bottom edge
- Color bar widths: browse/play 91%, prev/next default, stop/pause 84%

### Tap animation system

All deck buttons (`.dcd-btn`) and overlay buttons (`.overlay-btn`) share the same physical press animation. JS manages the class; CSS defines the geometry and timing.

**Mechanics:**
- `pointerdown` → add `.btn-tapping`; `pointerup`/`pointercancel` → remove it
- Disabled buttons skip the class add (guarded in JS)
- `.btn-tapping` applies identical geometry to `.btn-pressed`: face and top-edge collapse to `0.1×ts`, color layers expand

**Timing:**
- Press (into tapped state): `60ms ease-out` — defined on the tapping/pressed selector, overrides the base transition
- Return (back to normal): `220ms cubic-bezier(0.65, 0, 1, 1)` — strong ease-in; starts nearly motionless for ~80ms creating a perceptual dwell at the bottom, then accelerates back up

**Latch vs. flash:**
- **play / pause**: `.btn-tapping` fires on tap; `.btn-pressed` takes over from the audio event, keeping the button depressed
- **browse / prev / next / stop / all overlay buttons**: `.btn-tapping` fires and returns — no latch

**Overlay buttons** use parallel inner elements (`overlay-btn-color-fade`, `overlay-btn-color-pure`, `overlay-btn-top-edge`, `overlay-btn-face`) with identical timing values.

---

## Overlay Screens (Queue Panel / Browser)

### Sheet layout

A single `#overlay-sheet` (`position: fixed; inset: 0; height: 100dvh`) contains `.dual-panels` (flex: 1, `position: relative`) and a `.sheet-footer` (shared action bar). Both panels live inside `.dual-panels` as `position: absolute; top: 0; bottom: 0; width: 80%` elements — queue anchored left, browser anchored right. They overlap; the focused panel is raised via `z-index: 2`.

**Depth cue:** focused panel gets a directional box-shadow falling toward the peeking strip: `−10px 0 20px rgba(0,0,0,0.32)` for browser (shadow falls left), `10px 0 20px rgba(0,0,0,0.32)` for queue (shadow falls right).

**Visibility:** `#overlay-sheet` uses `visibility: hidden` (delay `220ms`) rather than `display: none` so close animations can complete before the element disappears.

### Sheet animation

Panels slide in from their respective edges; footer slides up from below — all independent so there's no diagonal motion.

| Element | Open | Close |
|---|---|---|
| Panels | `260ms cubic-bezier(0.2, 0, 0.5, 1)` | `210ms ease-in` |
| Footer | `270ms cubic-bezier(0.2, 0, 0.5, 1)` | `220ms ease-in` |

**Nudge on focus switch:** `nudgePanel(el, offsetPx, durationMs)` displaces the incoming panel by `5px` then springs back. Duration differs by side: browser = `80ms`, queue = `130ms` — the slower queue nudge compensates for the eye being drawn to the left content edge rather than the right.

### Focus model & interaction

`overlaySheet.classList` carries `focus-browser` or `focus-queue`. Switching focus fires the nudge and updates button states (Add disabled except on browser with a path selected; Clear disabled only when queue is actually empty).

**Two-tap guard:** `queueWasFocusedAtPointerDown` (set on `pointerdown`) gates both track-play and empty-queue-to-browser transitions. First tap focuses the panel; second tap acts. This prevents accidental play when switching from browser to queue and tapping over a track row.

### Navbar

Same gradient as the player header (`#f8f6f7 → #eeeceb → #e8e5e7`), same border and inset shadow. No horizontal padding — the title tab handles its own edge positioning. `min-height: 3.5× --ts`; `padding-top: env(safe-area-inset-top)`.

**Title tab (`.nav-tab`):** a label-sticker element flush to one panel edge. Rounded corners on the inner side only (facing the panel center); outer corners squared against the edge. Vertical padding `0.35× --ts`. Background gray matching the player chrome. Text `0.82× --ts`, weight 700, tracking `0.05em`, `text-shadow: none`.
- Queue panel: `.nav-tab-left` — `border-radius: 0 0.5ts 0.5ts 0`, left edge flush
- Browser panel: `.nav-tab-right` — `border-radius: 0.5ts 0 0 0.5ts`, right edge flush, `margin-left: auto`

**Up button (`.nav-up-btn`):** `align-self: stretch`, `min-width: 3.5× --ts` — full-height tap target with no background, just the `‹` glyph. `visibility: hidden` by default; `.visible` class reveals it.

### Browser folder indicators & file interaction

Folders already loaded into the active queue carry `.is-loaded` on the browser item. CSS `filter: sepia(1) hue-rotate(100deg) saturate(2.5) brightness(0.92)` on `.browser-item.is-loaded.is-folder .browser-item-icon` tints the folder emoji green. Only the exact loaded folder path is marked — parent directories are not. Indicators are stripped synchronously on clear (DOM class removal) rather than re-fetching, to avoid a flash.

File rows are tappable and add a single track as its own queue item (one-element `files` array). The file path is constructed as `browseCurrent.path + "/" + filename` to match the full-path format that `/files` returns and `audioUrl()` expects.

### Item lists (tray treatment)
The scroll containers (`#browser-items`, `#qp-items`) sit inset from the overlay edges: `margin: 0 calc(var(--ts) * 0.28)` with `border-left/right: 1px solid var(--border)` and `box-shadow: inset 0 3px 6px rgba(0,0,0,0.09)` — creates a recessed tray feel rather than full-bleed rows. Items additionally have `margin: 0 calc(var(--ts) * 0.19)` so borders don't reach the tray wall.

- Queue items: warm gradient `#f9f5f6 → #ece5e7`, border `--border`
- Active (now playing): dark `#161a22 → #0d1017`, orange title
- Section headers: medium gray `#818083 → #666467`, light text, `0.85× --ts`, sentence case — format is `Artist - Album` (populated from metadata once loaded, folder name until then)

### Active track play indicator
Active queue items show a `▶` glyph in the left padding zone via a `.track-play` flex child (`margin-left: 0.75× --ts`, `width: 0.7× --ts`, `visibility: hidden` by default). CSS `.track-item.active .track-play { visibility: visible }` reveals it. Track numbers always show in `.track-num` — the icon never replaces them. This keeps all rows pixel-aligned regardless of active state.

### Summary bar
Dark display-style band `#0d1017` with `--display-text` and `--track-text` stats — visually anchors the list and echoes the center display.

### Action area
Matches player button zone:
- Labels row: `#ffffff → #f5f5f5`, border `#dadada`
- Action bar: `#eeeceb → #e0dedf`, border `#ccc9cb`

---

## Spacing Scale

All spacing derives from `--ts`. Common multiples:
- `0.35×` — tight padding (button zone)
- `0.55×` — standard padding
- `0.6×` — player header vertical padding (intentionally tighter than horizontal to save viewport height)
- `0.35×` — overlay navbar tab vertical padding (`env(safe-area-inset-top)` handles the top; `min-height: 3.5ts` sets overall bar height)
- `1.2×` — header horizontal padding
- `1.15×` vertical / `1.4×` horizontal — center section (asymmetric; vertical reduced to recover space for tape area)

---

## Player Button State Machine

Each deck's play and pause buttons have three mutually exclusive latch states, managed by `setPlayerButtons(player, state)` in `app.js`:

| State | Play btn | Pause btn | Audio |
|---|---|---|---|
| `'playing'` | pressed | clear | playing |
| `'paused'` | clear | pressed | paused, position held |
| `'idle'` | clear | clear | paused, position held |

### Button intent

Each transport button has a single, non-toggling intent:

| Button | Behavior |
|---|---|
| **play** | Starts playback only. No-op if already playing. |
| **pause** | Toggles: pauses if playing, resumes if paused. |
| **stop** | Always lands in `'idle'` — clears both latches, position preserved, no resume implied. |

### Stop button behavior

Stop always lands in `'idle'` — both latches clear, position preserved, no resume implied.

| Audio state when stop pressed | What happens |
|---|---|
| Playing | `stopFlagA/B` set → `pause()` called → pause event resolves to `'idle'` |
| Paused (pause latched) | Audio already paused; `setPlayerButtons('idle')` called directly |
| Idle | No-op |

**Why the flag exists:** iOS Safari fires the `pause` event asynchronously. Calling `setPlayerButtons('idle')` in the same tick as `pause()` gets overwritten when the event fires later. `stopFlagA`/`stopFlagB` intercept the pause listener so it resolves to `'idle'` instead of `'paused'`.

The difference between `'paused'` and `'idle'`: both hold position and have audio paused, but `'paused'` signals "resume expected" (pause button lit), while `'idle'` signals "no expectation" (nothing lit). Stop always produces `'idle'`.

---

## Reference

Visual reference: **Technics M202 Stereo Double Cassette Deck** (`assets/references/technics.jpg`)
- VU meter segment style (vertical dividers on level bars)
- Dual deck labeling ("Tape 1 Playback" / "Tape 2 Record/Playback")
- Brushed aluminum knob faces
- Center display / control zone layout
