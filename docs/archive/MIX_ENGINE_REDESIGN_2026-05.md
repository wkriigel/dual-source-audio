# Mix Engine Redesign Plan (Safari iOS Web App)

Captured: 2026-05-23 | Revised: 2026-05-23

## Objective

Replace the current center-section volume model with a DJ-style mix model:

1. The two horizontal bars in the display become live per-deck meters:
- Top bar = Deck 1 (Player A) RMS + peak
- Bottom bar = Deck 2 (Player B) RMS + peak

2. The center level knob becomes the mix control:
- 12 o'clock = equal deck contribution
- Counterclockwise = Deck 1 louder than Deck 2
- Clockwise = Deck 2 louder than Deck 1

This keeps the feature Safari-only and avoids native-wrapper dependencies.

---

## Why This Direction

- iOS Safari does not provide reliable JS access to system hardware volume.
- The current bars already occupy the correct visual location for meter behavior.
- A single mix knob matches real-world deck mental models and the desired balancing workflow.

---

## Current Baseline (Code Anchors)

- Current bars are volume sliders:
  - Markup in `public/index.html` (`#vol-track-a`, `#vol-track-b`, hidden `#vol-a`, `#vol-b` ranges).
  - Visual model in `public/style.css` under `.vol-mixer`, `.vol-track`, `.vol-range`.
  - JS writes bar state via `updateVolBarVisual()` in `public/app.js`.

- Current audio graph:
  - `MediaElementSource -> gainNodeA/B -> destination` in `initAudioContext()` (`public/app.js`).

- Current knob:
  - `#level-knob-pointer` rotates via `updateLevelKnob()` in `public/app.js`.
  - It currently reflects fallback/system-volume logic that is not useful in Safari-only mode.
  - The knob has no user interaction — it is display-only today.

---

## Target Interaction Model

### 1) Meter Bars (readonly)

- Bars show signal activity, not user volume.
- Each bar displays RMS body + peak hold marker.
- No pointer interaction, no hidden input overlays.

### 2) Mix Knob (interactive, touch-draggable on iOS)

- Knob controls mix balance only.
- Range: full left = Deck 1 dominant; center = equal-power blend; full right = Deck 2 dominant.
- Physical angle window: −135° to +135° (existing limits, unchanged).
- **Touch interaction is required.** See dedicated section below.

---

## Deck Identity and Display Labeling

**The two meter bars are NOT stereo L/R. They are Deck 1 and Deck 2.**

Deck identity is already communicated by the existing track count / position display rows above and below the meter bars (`track-count-a`, `queue-time-a`, etc.). No additional D1/D2 labels are needed inside the meter area.

### Bar orientation convention

- Top bar: Deck 1 / Player A (audiobook player).
- Bottom bar: Deck 2 / Player B (music player).
- This matches the screen top-to-bottom layout (Player A above, Player B below).

---

## Meter Behavior Model

This is the core of what makes the meter feel professional versus a simple fill bar.

### Signal chain tap point

Meters tap **post-gain** on each deck's gain node (after the mix knob applies its equal-power balance). This means:
- What you see is what you hear.
- If Deck 2 is faded down by the mix knob, its meter reflects the attenuated level.
- Tap: `gainNodeA/B output -> analyserA/B (no output connection needed)`.

### Ballistics model

| Parameter      | Target behavior                                  | Rationale                                     |
|----------------|--------------------------------------------------|-----------------------------------------------|
| RMS attack     | Fast (1-2 frames, ~16-33ms)                      | Don't miss transients in the body              |
| RMS release    | Slow (~300ms time constant)                      | Stable, readable; avoids nervous jitter        |
| Peak attack    | Instantaneous (1 sample max over the frame)      | Always catch the true peak                    |
| Peak hold      | 1500ms hold at max before starting decay         | Gives eye time to register before falling      |
| Peak decay     | ~1500ms linear fall to zero after hold expires   | Slow enough to feel smooth, fast enough to reset |

Smoothing formula (per frame):
```
smoothedRms = prev * (1 - k_rms) + current * k_rms
// k_rms ~0.15 gives ~300ms release at 60fps
// k_rms ~0.6 for faster attack on rising signal
// Use asymmetric: rising=0.6, falling=0.08
```

### dBFS mapping

Convert amplitude to a display position (0.0 to 1.0):

```
floor = -60 dBFS  → display 0.0
ceiling = 0 dBFS  → display 1.0
position = clamp((dBFS - (-60)) / 60, 0, 1)
where dBFS = 20 * log10(amplitude)  [amplitude from getFloatTimeDomainData]
```

### Zone coloring (within the RMS fill)

| Zone          | Position range | Color                    |
|---------------|----------------|--------------------------|
| Normal        | 0 – 85%        | `--vol-white` (#edecec)  |
| Hot           | 85 – 97%       | `--vol-orange-drk` (#d74107) |
| Clip          | 97 – 100%      | bright red indicator     |

The clip zone (rightmost 3%) is a fixed visual indicator element that lights solid red when the instantaneous peak reaches it, then holds briefly. It does not scroll with the fill — it is a persistent zone at the right edge.

### Segment layout (CSS vars)

Two CSS custom properties written per frame per deck:
- `--mr`: RMS display position, [0.0, 1.0]
- `--mp`: Peak hold display position, [0.0, 1.0], always >= `--mr`

The bar layout uses 5 flex segments:

```
[ rms-normal ][ rms-hot ][ gap-to-peak ][ peak-sliver ][ background ]
```

- `rms-normal`: `width: min(var(--mr), 0.85) * track-width`, background `--vol-white`
- `rms-hot`: `width: max(0, var(--mr) - 0.85) * track-width`, background `--vol-orange-drk`
- `gap-to-peak`: `width: (var(--mp) - var(--mr)) * track-width`, background `--vol-dark`
- `peak-sliver`: fixed sliver width, background `--vol-sliver` (#ff7d4a)
- `background`: `flex: 1`, background `--vol-dark`

When Deck is silent: all segments collapse to zero, meter shows fully dark.

---

## iOS Knob Touch Interaction

**This is the highest-risk area of the feature.** The knob currently has zero user interaction. Implementing rotary drag on iOS Safari has several non-obvious failure modes.

### Interaction model: Vertical delta drag (best practice for web audio)

The established best practice for touch rotary knobs in web audio interfaces — used by NexusUI, WebAudio Controls, Tone.js demos, and djay Pro's web interface — is **vertical delta drag**:

- Touch anywhere on the knob face.
- Drag **up** → knob turns clockwise (more Deck 2).
- Drag **down** → knob turns counterclockwise (more Deck 1).
- The knob pointer rotates to show the current value.
- Only the **change in Y** position matters, not where the drag started.

This avoids all the failure modes of radial tracking (unstable angle at center, dead zone ambiguity, SVG coordinate transforms) and is highly reliable on iOS.

### Implementation

```js
const KNOB_SENSITIVITY = 0.008; // mix units per pixel — 125px for full sweep
let knobDragStartY   = 0;
let knobDragStartMix = 0;
let knobDragging     = false;

// pointerdown on .level-knob-wrap (listener added with { passive: false })
function onKnobDown(e) {
  e.preventDefault();
  knobWrap.setPointerCapture(e.pointerId);
  knobWrap.classList.add('knob-dragging');
  knobDragStartY   = e.clientY;
  knobDragStartMix = mixBalance;
  knobDragging     = true;
}

// pointermove on window (or knobWrap after capture)
function onKnobMove(e) {
  if (!knobDragging) return;
  const dy     = knobDragStartY - e.clientY;  // up = positive = CW = more Deck 2
  const newMix = Math.max(-1, Math.min(1, knobDragStartMix + dy * KNOB_SENSITIVITY));
  mixBalance   = newMix;
  applyMix(mixBalance);
  updateKnobPointer(mixBalance);
}

// pointerup / pointercancel
function onKnobUp() {
  knobWrap.classList.remove('knob-dragging');
  knobDragging = false;
}
```

### Sensitivity tuning

`0.008` = 125 CSS pixels for a full −1 to +1 sweep. This means:
- A short 60px swipe ≈ half-sweep in one direction.
- A deliberate slow drag gives fine control.
- Can be tuned by ear on device during testing.

### CSS requirements for the knob

```css
.level-knob-wrap {
  touch-action: none;    /* prevent iOS scroll from hijacking drag */
  cursor: ns-resize;     /* vertical drag affordance on desktop */
}

.level-knob-pointer {
  transition: transform 120ms linear;   /* exists today */
}

.knob-dragging .level-knob-pointer {
  transition: none;      /* remove lag during active drag */
}
```

The `.knob-dragging` class is added to `.level-knob-wrap` on `pointerdown` and removed on `pointerup`/`pointercancel`.

### Risks and mitigations

| Risk | Mitigation |
|---|---|
| iOS scroll stealing the drag gesture | `touch-action: none` on `.level-knob-wrap` + `e.preventDefault()` in `pointerdown` (non-passive listener required) |
| CSS transition creating 120ms lag during drag | Add/remove `.knob-dragging` class |
| Finger leaves SVG bounds mid-drag | `setPointerCapture` on `pointerdown` ensures continued tracking |
| `passive: false` requirement for `e.preventDefault()` | Explicitly pass `{ passive: false }` to the `pointerdown` addEventListener call |

### Touch target size

The knob renders at `min(22vw, 90px)`. On iPhone 15 Pro (393pt wide):
- 22vw ≈ 86pt. Adequate for a knob face tap target.
- The full SVG circle is the hit target (not just the pointer line).

---

## Audio Math / Engine Plan

### 1) Mix law: Equal-Power Crossfade

This is a **blend control**, not a balance control. The distinction:

- A **balance control** pegs one deck at 1.0 and only attenuates the other. The knob only does one thing at a time — in the CCW half, the audiobook is always at full and you're just pulling down the music.
- An **equal-power crossfade** moves both levels simultaneously as you turn. CCW: Deck 1 rises toward 1.0 AND Deck 2 falls. The effect on the ratio compounds, making the knob feel meaningful and responsive across its entire range. This is what every mixing console and DJ deck uses for a blend control.

The −3dB at center (both at ~0.707) is not a "quieter" position — it's the natural 50/50 blend point. Hardware volume controls the overall listening level.

```txt
mix in [-1, +1]
t = (mix + 1) / 2          // map to [0, 1]
gainA = cos(t * PI/2)      // 1.0 at full CCW, ~0.707 at center, 0.0 at full CW
gainB = sin(t * PI/2)      // 0.0 at full CCW, ~0.707 at center, 1.0 at full CW
```

Examples:
| mix | gainA | gainB | notes |
|-----|-------|-------|-------|
| 0   | 0.707 | 0.707 | 12 o'clock — equal blend (-3dB each) |
| −0.5 | 0.924 | 0.383 | halfway CCW — Deck 1 dominant |
| −1.0 | 1.0   | 0.0   | full CCW — only Deck 1 |
| +0.5 | 0.383 | 0.924 | halfway CW — Deck 2 dominant |
| +1.0 | 0.0   | 1.0   | full CW — only Deck 2 |

**Clipping risk**: Both gain nodes already sum at the same destination today (gainA=1.0, gainB=0.7). Equal-power at center produces 0.707 per deck — actually lower combined amplitude than today. No new risk is introduced.

### 2) Analyser node topology

```txt
srcA -> gainA -> destination
             -> analyserA   (no output connection needed)

srcB -> gainB -> destination
             -> analyserB
```

Recommended `fftSize`: 2048. Gives a 1024-sample buffer at 44.1kHz ≈ 23ms per frame — acceptable for meter ballistics.

### 3) Meter loop

- Use `requestAnimationFrame`.
- Short-circuit when `document.hidden` to conserve power.
- Pull `Float32Array` via `getFloatTimeDomainData`.
- Compute RMS: `sqrt(mean(sample^2))`, then convert to dBFS.
- Compute instantaneous peak: `max(abs(sample))` over the frame, then convert to dBFS.
- Apply asymmetric smoothing to RMS (faster attack, slower release).
- Apply peak hold logic with timestamp.
- Write `--mr` and `--mp` CSS vars on each deck's meter element.

---

## UI / CSS Refactor Plan

### 1) Markup changes (`public/index.html`)

- Keep two bar rows, rename to meter semantics.
- Remove `#vol-a`, `#vol-b` sliders.
- Add "D1" / "D2" label spans inside the display.
- Add 5-segment meter markup per bar (rms-normal, rms-hot, gap, peak-sliver, bg).
- Add `touch-action: none` to `.level-knob-wrap` (via CSS, not inline attribute).

### 2) CSS changes (`public/style.css`)

- Rename `.vol-track` → `.meter-track`, `.vol-mixer` → `.meter-display` (or keep old names with added behavior — implementor choice).
- Add `--mr`, `--mp` CSS vars with defaults of 0.
- Define segment widths using the 5-zone layout.
- Add `.knob-dragging` rule suppressing pointer transition.
- Add `touch-action: none` on `.level-knob-wrap`.
- Keep all other visual tokens (`--vol-white`, `--vol-orange-drk`, `--vol-sliver`, `--vol-dark`) — reuse them for the meter.

### 3) Knob affordance

- Add `cursor: pointer` to knob wrap.
- Add pointer event listeners with radial angle tracking.
- Apply `mixBalance` → equal-power gains whenever knob updates.
- Update pointer rotation from `mixBalance`.

---

## JS Refactor Plan (`public/app.js`)

### Phase A: Data model

Add state:
- `mixBalance` in `[-1, 1]`, default `0`.
- Per-deck meter state: `{ analyser, buffer, smoothedRms, peakDisplay, peakHeldAt }`.

Remove:
- `systemVolumeLevel`, `requestSystemVolumeFromNative`, `postToNativeBridge`, `estimateFallbackLevel`.
- `updateVolBarVisual()` function.
- `volA`/`volB` DOM refs and event listeners.
- `targetVolA`/`targetVolB` (replaced by equal-power law).
- The `systemvolumechange` event listener.
- `window.AudioShelf_setSystemVolume`.
- The two `requestSystemVolumeFromNative` calls in init.

### Phase B: Audio graph wiring

In `initAudioContext()`:
- After gain node creation, create two analyser nodes.
- Set `fftSize = 2048`.
- Connect: `gainNodeA.connect(analyserA)`, `gainNodeB.connect(analyserB)`.
- Do NOT connect analysers to destination — they are tap-only.
- Initialize float buffers: `new Float32Array(analyser.fftSize)`.

### Phase C: Mix knob behavior

- `applyMix(balance)`: compute equal-power gains, write to `gainNodeA/B.gain.value`.
  - `t = (balance + 1) / 2`
  - `gainA = Math.cos(t * Math.PI / 2)`
  - `gainB = Math.sin(t * Math.PI / 2)`
- `updateKnobPointer(balance)`: compute angle = `balance * 135` degrees, apply to `#level-knob-pointer`.
- Pointer event handlers: `onKnobDown`, `onKnobMove`, `onKnobUp` on `.level-knob-wrap`.
- On move: delta vertical drag (see Knob Touch section), clamp to [-1,1], call `applyMix` + `updateKnobPointer`.

### Phase D: Meter loop

```js
function meterLoop() {
  if (!audioCtx) { requestAnimationFrame(meterLoop); return; }
  if (document.hidden) { requestAnimationFrame(meterLoop); return; }
  updateMeter('a', analyserA, meterA);
  updateMeter('b', analyserB, meterB);
  requestAnimationFrame(meterLoop);
}

function updateMeter(deck, analyser, state) {
  analyser.getFloatTimeDomainData(state.buffer);
  // compute instantaneous rms and peak
  // apply asymmetric smoothing to rms
  // apply peak hold logic
  // convert to dB, map to [0,1] with -60dB floor
  // write --mr and --mp to meter DOM element
}
```

Start loop on page load (loop idles harmlessly before audio context exists).

### Phase E: Persistence

- Add `mixBalance` to `saveNow()` payload.
- Read `s.mixBalance` in `restoreState()`, call `applyMix` + `updateKnobPointer` if present.

---

## Rollout Strategy — 5 Chunks (Additive-First)

Key rule: Chunks 1–4 are **additive only**. Nothing is removed until Chunk 5. The app is never in a half-broken state mid-feature.

### Chunk 1 — CSS only (~10 min)
Add new `.meter-*` CSS classes alongside existing `.vol-*` classes. Add `touch-action: none` and cursor to `.level-knob-wrap`. Add `.knob-dragging` transition suppression.
No HTML or JS changes.
**Visible test**: page looks identical to today. Zero risk.

### Chunk 2 — HTML structure (~10 min)
Swap vol segment divs for 5-segment meter divs inside `.vol-mixer`. Keep `#vol-a`, `#vol-b` range inputs (JS still references them). Bars will be fully dark — correct, CSS vars not set yet.
**Visible test**: `node --check` passes, no console errors, bars appear dark/empty.

### Chunk 3 — Analyser wiring + meter loop (~20 min)
Add two `AnalyserNode`s in `initAudioContext()`. Add `requestAnimationFrame` meter loop writing `--mr`/`--mp`. Gains completely untouched.
**Visible test**: play Deck 1 → top bar animates. Play Deck 2 → bottom bar animates. Peak marker holds and falls.

### Chunk 4 — Knob interaction + mix engine (~20 min)
Add pointer event listeners to `.level-knob-wrap`. Implement `applyMix()` (equal-power law) and `updateKnobPointer()`. Old vol listeners still wired — harmless.
**Visible test**: drag knob on iPhone — pointer follows, audio balance shifts. Test on device before proceeding.

### Chunk 5 — Cleanup (~15 min)
Remove vol sliders from HTML. Remove vol JS listeners and system-volume bridge code. Update `resumeWithFade()`. Rename label to "mix". Add `mixBalance` persistence.
**Visible test**: full regression — queue, play, pause, reload, state restore all still work.

---

## Test Plan

### Functional

1. With only Deck 1 playing: top meter active, bottom near zero.
2. With only Deck 2 playing: bottom meter active, top near zero.
3. Both playing, knob center: both audible at comparable level.
4. Turn knob left: Deck 1 louder; meter for Deck 2 drops (post-gain tap).
5. Turn knob right: Deck 2 louder; meter for Deck 1 drops.
6. Peak marker: holds ~1.5s after loud transient, then decays.
7. Save/reload: mix position persists.

### iOS touch

1. Touch and drag knob radially — pointer follows finger angle.
2. Drag into the dead zone (bottom gap) — pointer clamps to limit.
3. Fast drag: no lag (transition suppressed during drag).
4. Drag off the knob — pointer capture keeps tracking.
5. Scroll near knob does not trigger mix change.

### UX / Visual

1. "D1" / "D2" labels visible in display, not confused with stereo markings.
2. Meter update smooth (no harsh jitter), peak marker visible and decays naturally.
3. Knob angle matches stored value on restore.
4. Mechanical style consistent with existing player aesthetic.

### Performance

1. No observable frame drops on iPhone Safari during dual playback.
2. Meter loop does not run when tab is backgrounded.

---

## Open Decisions

1. **Mix label phrasing**: The `.level-label` text below the knob changes from "level" to **"mix"**. This is the standard on every real mixing console and DJ mixer — the surrounding context (meter bars, player sections above/below) identifies the decks. No additional annotation needed on the label itself.

2. **Clip zone**: Clipping is not a real concern (balance control never amplifies above 1.0 per deck, and two streams at unity are the same risk level as today). The clip zone (97–100%) can be included visually for meter completeness but may never trigger in practice. Simplification option: omit the clip zone entirely and just show normal (white) and hot (orange) zones with a hard right edge. Recommend: keep it — adds professional look with near-zero implementation cost.

3. **Sensitivity tuning**: `0.008` (125px per full sweep) is a starting point. Adjust on device — if the knob feels too twitchy, reduce; if sluggish, increase.

4. **`resumeWithFade()` ramp targets**: currently ramps to `targetVolA`/`targetVolB` (removed in Slice 3). The implementor must update this to ramp to the balance-control gains derived from the current `mixBalance` value.

---

## Acceptance Criteria (Definition of Done)

1. Bars are true per-deck RMS/peak meters, not sliders.
2. "D1" / "D2" labels make deck identity clear.
3. Knob is the sole center-section balance control, touch-draggable on iOS.
4. 12 o'clock creates equal perceived blend; both directions bias correctly.
5. Peak marker holds and decays naturally.
6. Safari on iOS behavior is stable without native wrapper dependencies.
7. All system-volume bridge code paths are removed.

---

## Reference Notes

- `AnalyserNode`: https://developer.mozilla.org/en-US/docs/Web/API/AnalyserNode
- `getFloatTimeDomainData()`: https://developer.mozilla.org/en-US/docs/Web/API/AnalyserNode/getFloatTimeDomainData
- `setPointerCapture()` for drag tracking: https://developer.mozilla.org/en-US/docs/Web/API/Element/setPointerCapture
- `touch-action` CSS (iOS scroll suppression): https://developer.mozilla.org/en-US/docs/Web/CSS/touch-action
- Equal-power crossfade: https://webaudioapi.com/samples/crossfade/
- Pointer Events API (iOS Safari support): iOS 13+, fully supported
