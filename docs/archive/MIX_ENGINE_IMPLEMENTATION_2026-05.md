# Prompt: Implement Mix Engine Redesign (AudioShelf)

You are working in `C:\path\to\audioshelf`.

Implement the feature spec in `MIX_ENGINE_REDESIGN_PLAN.md`.

## Constraints

1. This app must run as a Safari web app on iOS (no native wrapper required).
2. Keep existing player visual language and mechanical style.
3. Preserve all queue/add/player behavior that is unrelated to center mixer redesign.
4. Make incremental, testable changes and run `node --check public/app.js` after each slice.

## Feature Goal

1. Convert the two horizontal center bars from volume sliders into readonly per-deck meters:

- Top bar = Deck 1 (Player A) RMS + peak
- Bottom bar = Deck 2 (Player B) RMS + peak
- Deck identity is communicated by existing track count rows above/below bars — no new labels needed

2. Repurpose the center level knob into an interactive deck mix control:

- 12 o'clock = equal blend (both at ~0.707, −3dB — natural 50/50 mix point)
- Counterclockwise: Deck 1 rises toward 1.0, Deck 2 falls toward 0.0
- Clockwise: Deck 2 rises toward 1.0, Deck 1 falls toward 0.0
- Knob is touch-draggable on iOS Safari: vertical delta drag (up = CW, down = CCW)
- Rename knob label from "level" to "1 · mix · 2" (or confirm phrasing before build)

## Required Implementation Steps

### Slice 1 — Meter display (no gain changes)

1. Refactor markup in `public/index.html`:
   - Remove hidden range inputs `#vol-a` and `#vol-b`.
   - Replace the 4-element flex vol segments with a 5-segment meter layout per bar:
     `meter-seg-normal`, `meter-seg-hot`, `meter-seg-gap`, `meter-seg-peak`, `meter-seg-bg`.
   - No D1/D2 labels needed — existing track count rows identify the decks.
   - Keep the two-row bar layout in the existing display area.

2. Refactor styles in `public/style.css`:
   - Add CSS vars `--mr` (rms, 0-1) and `--mp` (peak, 0-1) to `.meter-track` (default 0).
   - Wire segment widths to these vars using the zone-split layout:
     - `meter-seg-normal`: `width: min(calc(var(--mr) * track-width), 85% of track-width)` — `--vol-white` color
     - `meter-seg-hot`: hot portion above 85% of `--mr` — `--vol-orange-drk` color
     - `meter-seg-gap`: space between RMS and peak — `--vol-dark` color
     - `meter-seg-peak`: fixed sliver — `--vol-sliver` color
     - `meter-seg-bg`: `flex: 1` remainder — `--vol-dark` color
   - Track width reference uses `(100% - sliver-width)` for segments that scale.
   - Ensure bars are clearly readonly: no pointer cursor, no hidden overlay.
   - Add `touch-action: none` and `cursor: pointer` to `.level-knob-wrap`.
   - Add `.knob-dragging .level-knob-pointer { transition: none; }`.

3. Wire analysers in `public/app.js`:
   - In `initAudioContext()`, after gain nodes: create two `AnalyserNode`s (`fftSize = 2048`).
   - Connect: `gainNodeA.connect(analyserA)`, `gainNodeB.connect(analyserB)` — no output connection.
   - Initialize state objects: `{ analyser, buffer: new Float32Array(2048), smoothedRms: 0, peakDisplay: 0, peakHeldAt: 0 }`.

4. Add meter render loop:
   - `requestAnimationFrame` loop starting on page load.
   - Short-circuit when `document.hidden` or `!audioCtx`.
   - Per deck per frame:
     - `getFloatTimeDomainData(buffer)`
     - Instantaneous peak: `max(|sample|)` over buffer
     - RMS: `sqrt(mean(sample^2))`
     - Convert both to dBFS: `20 * log10(amplitude)`, clamp to [-60, 0]
     - Map to [0, 1]: `(dBFS + 60) / 60`
     - Apply asymmetric RMS smoothing: k = 0.6 rising, 0.08 falling
     - Peak hold: if instantaneous peak > `peakDisplay`, update and stamp `peakHeldAt = now`.
       After 1500ms, linearly decay `peakDisplay` at rate `1/1500ms per ms`.
     - Write `--mr` and `--mp` to the meter DOM element.

### Slice 2 — Knob interaction and mix engine

5. Add `mixBalance` state:
   - `let mixBalance = 0;` in `[-1, 1]`.

6. Implement `applyMix(balance)` using equal-power crossfade law:
   ```js
   // equal-power blend: both levels move simultaneously; center = -3dB each (natural blend)
   const t  = (balance + 1) / 2;
   const gA = Math.cos(t * Math.PI / 2);
   const gB = Math.sin(t * Math.PI / 2);
   if (gainNodeA) gainNodeA.gain.value = gA;
   if (gainNodeB) gainNodeB.gain.value = gB;
   ```

7. Implement `updateKnobPointer(balance)`:
   - angle = `balance * 135` degrees.
   - Apply `rotate(angle, 130.5, 126.5)` to `#level-knob-pointer`.
   - Rename the existing `setLevelKnob` to this purpose or repurpose it.

8. Add Pointer Events knob interaction on `.level-knob-wrap` — vertical delta drag:
   ```js
   const KNOB_SENSITIVITY = 0.008; // mix units per pixel (~125px full sweep)
   let knobDragStartY = 0, knobDragStartMix = 0, knobDragging = false;
   ```
   - `pointerdown` (`{ passive: false }`):
     - `e.preventDefault()` — suppress iOS scroll.
     - `knobWrap.setPointerCapture(e.pointerId)` — keep tracking after finger leaves element.
     - `knobDragStartY = e.clientY`, `knobDragStartMix = mixBalance`.
     - Add `.knob-dragging` class to suppress the 120ms CSS transition.
     - `knobDragging = true`.
   - `pointermove`:
     - If not `knobDragging`, return.
     - `dy = knobDragStartY - e.clientY` (up = positive = CW = more Deck 2).
     - `mixBalance = clamp(knobDragStartMix + dy * KNOB_SENSITIVITY, -1, 1)`.
     - Call `applyMix(mixBalance)` and `updateKnobPointer(mixBalance)`.
   - `pointerup` / `pointercancel`:
     - Remove `.knob-dragging` class.
     - `knobDragging = false`.

### Slice 3 — Cleanup

9. Remove dead code:
   - `systemVolumeLevel`, `requestSystemVolumeFromNative`, `postToNativeBridge`, `estimateFallbackLevel`.
   - `updateVolBarVisual()`.
   - `volA`, `volB` DOM refs and their `input` event listeners.
   - `targetVolA`, `targetVolB` (gains now come entirely from `applyMix`).
   - `window.AudioShelf_setSystemVolume` and the `systemvolumechange` listener.
   - The two `requestSystemVolumeFromNative` calls at init.
   - `updateLevelKnob()` and related system-volume helpers.

10. Persistence updates:
    - Add `mixBalance` to `saveNow()` payload.
    - In `restoreState()`, read `s.mixBalance ?? 0`, call `applyMix` + `updateKnobPointer`.

11. Label change: update `<span class="level-label">level</span>` in HTML to `mix`.

## Safety / Regression Requirements

1. Do not break: queue/add flows, stop/play/pause behavior, state restore for queues and track position.
2. `resumeWithFade()` must be updated: it currently ramps to `targetVolA`/`targetVolB`. After Slice 3, replace with equal-power targets: `t = (mixBalance+1)/2`, `gA = cos(t*π/2)`, `gB = sin(t*π/2)`.
3. Avoid null-reference errors: all analyser/meter code guards against `!audioCtx`.
4. Keep code ASCII and consistent with existing style.

## Verification Checklist

1. `node --check public/app.js` passes after each slice.
2. With only Deck 1 playing: top meter active, bottom near zero.
3. With only Deck 2 playing: bottom meter active, top near zero.
4. Both playing, knob center: both audible at comparable contribution.
5. Turn knob left/right: audible balance shifts; meters reflect post-gain levels.
6. On iPhone: drag knob radially — pointer follows without lag, no scroll interference.
7. Peak marker holds ~1.5s after a transient, then decays.
8. Reload preserves `mixBalance` and knob position.
9. No console errors in queue/add/player navigation flow.
10. "mix" label visible below knob.

## Deliverable Format

1. Summarize what changed and why.
2. List edited files.
3. Provide quick manual test steps (separate for desktop and iPhone).
4. Note any unresolved risk or follow-up tuning items.
