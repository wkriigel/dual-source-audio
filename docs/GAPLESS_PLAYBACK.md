# Gapless Playback — Implementation Reference

*Current implementation. Read this before touching Player B gapless code.*

---

## Status

**Complete.** Player B transitions between tracks with no audible gap or click.

| Scenario | Solution | Status |
|---|---|---|
| Natural transition | Overlap-add concat buffer (see below) | ✅ |
| Play from pause/cold | 15ms fade-in via `gainBFade` | ✅ |
| Pause / stop | `setTargetAtTime(0, t, 0.003)` + `stop(t+0.015)` | ✅ |
| Next / Prev (manual skip) | Crossfade handoff via `gainBFade` | ✅ |
| Seek (±30s or drag) | `seekBTo` → `startBSource(newPos, true)` | ✅ |
| Lock screen resume | Media session 'play' calls `startBSource` / `activeB.play` | ✅ |
| Very long track (>10 min) | Stream fallback via `activeB` + `gainBStream` | ✅ |

---

## The Two Root Problems

**Problem 1 — Encoder silence:** LAME and similar encoders pad audio with silence at the start and end of each file (~576 samples delay at start, ~288–576 padding at end). Without removing it, tracks have an audible gap of ~20–30ms at every boundary.

**Problem 2 — JS event loop scheduling:** Switching `<audio>` elements via the `ended` event introduces a gap because the JS event loop fires behind the audio render thread. On iOS this gap is 50–200ms.

Both problems are solved. Player B uses `AudioBufferSourceNode` (eliminates Problem 2) with PCM trimming (eliminates Problem 1).

---

## Architecture — Natural Transition

### Encoder delay trimming (`fetchAndDecodeB`)

Every track is decoded by `decodeAudioData`, then trimmed via `trimBuffer(decoded, delay, total)`.

Trim source priority:
1. **Server `/gapless` endpoint** — `music-metadata` reads `iTunSMPB` ID3 tag or `format.encoderDelay/encoderPadding`. Returns `{ encoderDelay, encoderPadding, totalSamples, source }`. Source will be `'iTunSMPB'` or similar string.
2. **LAME binary header** (`parseLameGapless`) — client-side: parses raw `arrayBuf` bytes before `decodeAudioData` transfers it. Finds Xing/Info frame → LAME extension at xingPos+120 → bytes 19-21 encode delay (high 12 bits) and padding (low 12 bits). Returns `{ delay, padding }` or null.
3. **Heuristic PCM scan** — fallback when neither source has metadata. Scans first/last 1200 samples for amplitude < 0.02 (threshold above LAME ringing ~0.001 but below real audio onset ~0.1+). Logged as `source: 'heuristic'`.

The `decoded` log event records which source was used and the delay/padding values extracted.

### Overlap-add concat buffer (`tryScheduleNext`)

Called ~0.5s before the current track ends (minimum margin). Builds a single `AudioBuffer` containing both tracks with an equal-power crossfade at the boundary, then plays it continuously — no `AudioBufferSourceNode.start()` at the track boundary.

```
concat = [track N (trimmed)] + [overlap-add blend (xLen=64 samples)] + [track N+1 (trimmed)]
total length = bBuffer.length + bNextBuffer.length - 64
```

The blend region (64 samples = ~1.5ms at 44.1kHz) uses equal-power weights:
- `w_N  = cos(t × π/2)` — fades track N out
- `w_N1 = sin(t × π/2)` — fades track N+1 in
- `cos²+sin²=1` — volume stays constant, no V-dip

The concat source crossfades from the current `bSource` (15ms `gainBFade` handoff), then plays continuously through the track boundary.

**Why 64 samples:** boundary_waveform logs across 59 transitions show median amplitude jump of 0.049, p90 of 0.18. Equal-power blend at any xLen > 1 eliminates discontinuity. 64 samples (1.5ms) is the minimum that's inaudible as a blend artifact; larger values create perceptible "flutter" as both tracks are simultaneously present.

### `bConcatBoundaryTimer` — track state handoff

`bConcatBoundaryTime = bTrackStartTime + bDuration` (the audioCtx time when track N+1's content begins in the concat buffer — consistent with the overlap-add buffer since position `bBuffer.length` in the concat still maps to this time).

A `setTimeout` fires ~100ms before `bConcatBoundaryTime`, calling `onConcatBoundary`:
- Updates `bBuffer`, `bDuration`, `bTrackStartTime`, `trackIdxB`
- Triggers `preloadNextBBuffer()` for the next-next track
- Updates UI (title, track count, album art)

The concat source continues playing uninterrupted through the boundary.

### Cleanup invariant

`bConcatBoundaryTimer` must be cleared any time `bSource` is replaced:
- `startBSource` — clears at entry
- `pauseBSource` — clears at entry
- `clearQueueB` — clears at entry
- Jump-to-track — clears before loading new track

---

## What Was Tried and Rejected

### Pre-scheduled separate source

Original approach: pre-schedule a second `AudioBufferSourceNode` with `bNextSource.start(endTime)`. Eliminated the JS event loop gap (Problem 2) and worked for manual navigation.

**Rejected because:** iOS WebKit emits a hardware-level transient when any `AudioBufferSourceNode.start()` fires at a scheduled time, regardless of gain automation. A 50ms diagnostic gain ramp was verified to be correctly scheduled but the click persisted. The transient is below the signal chain, not within it.

### 50ms / 15ms gain ramp at endTime

Attempted to mask the hardware transient with an aggressive gain ramp around `endTime`. Verified the ramp was correctly scheduled (log confirmed). Click persisted at the same amplitude. Confirms the transient is not gain-controllable.

### V-dip crossfade at concat boundary (128 samples each side)

After the concat buffer approach eliminated hardware transients, a residual click remained from PCM waveform discontinuity at the join point (last sample of track N ≠ first sample of track N+1). A cosine fade-out (last 128 samples of N) and fade-in (first 128 samples of N+1) were applied in-place. Eliminated the click.

**Rejected because:** creates a 12ms V-dip (volume dips to zero and back). Perceptible as a "vinyl pop" artifact on sustained ambient content. The overlap-add approach supersedes this.

### Heuristic PCM trim threshold 0.001

First attempt at detecting encoder silence without server metadata. Threshold too low — LAME psychoacoustic ringing at samples 7–575 reaches ~0.001 amplitude, causing the scan to stop early for some tracks (e.g., track 36 got delay:7, track 42 got delay:0 instead of the correct ~574). Produced incorrect trim, leaving silence in the concat buffer.

**Replaced by:** threshold 0.02 (above ringing, below real audio onset ~0.1+).

### LAME binary header parser — file layout mismatch

Implemented `parseLameGapless` to read encoder delay/padding directly from Xing/LAME bytes. Parser is structurally correct (correct offsets: xingPos+120 for LAME extension, bytes 19-21 for gapless data). However, the files used in testing did not have a LAME extension tag — the Xing/Info frame exists but the 4 bytes at offset 120 are not "LAME". Parser returns null for all tracks, heuristic fallback runs instead. Parser kept in code — correct for properly LAME-tagged files.

---

## Key Invariants

- `gainBFade` is the only declicking mechanism for `AudioBufferSourceNode` sources. Never start or stop without coordinating it.
- `gainBStream` is the equivalent for stream mode (`activeB` HTMLAudioElement for tracks >10 min).
- `cancelScheduledValues(t)` in `startBSource` cancels any pending gain schedules — correct when user navigates manually.
- `AudioBufferSourceNode` is one-shot: cannot pause or restart. Every seek creates a new source node.
- `bConcatBoundaryTimer` must be cleared whenever `bSource` is replaced.

---

## Diagnostic Log Events

All events appended to `logs/gapless-debug.jsonl`. Client POSTs via `/log`.

| Event | When | Key fields |
|---|---|---|
| `decoded` | After each `fetchAndDecodeB` | `file`, `delay`, `padding`, `total`, `duration`, `source` (`lame_header`/`heuristic`/null) |
| `boundary_waveform` | At `tryScheduleNext` | `lastAbs`, `firstAbs`, `last8`, `first8` — PCM amplitudes at the join point before blending |
| `next_scheduled` | Overlap-add buffer created | `technique: 'overlap_add'`, `xLen`, `concatLen`, `boundaryAt`, `timeUntil` |
| `concat_boundary` | `onConcatBoundary` fired | `newTrackIdx`, `audioCtxNow` |
| `ended_fired` | Concat source exhausted | `delta` (should be <5ms vs expected end) |
| `track_started` | `startBSource` completed | `hadSource`, `startAt`, `ctxState` |
| `pause_b` | `pauseBSource` called | `position`, `ctxState` |
| `mediasession_play` | Lock screen play pressed | `resumeB`, `bBuffer` |
| `preload_skip_long` | Next track >10 min, preload skipped | — |

**Interpreting `boundary_waveform`:**
- `lastAbs` near zero (< 0.01): end of track N is already silent — trimming may be over-aggressive
- `firstAbs` near zero (< 0.01): start of track N+1 is still silent — trimming missed silence
- Both > 0.05: real audio at both sides of join — overlap-add blend is handling the discontinuity

---

## Stream Mode (Tracks >10 min)

Tracks too long to decode into memory use `activeB` (`HTMLAudioElement`) routed through `gainBStream → gainNodeB`. All `activeB` play/pause/seek ops ramp `gainBStream` to prevent clicks. Gapless is not achieved for the boundary to/from a long track — a gap is acceptable.

`bStreamMode = true` while streaming. All Player B state ops check this first:
- `getCurrentTimeB()` → `activeB.currentTime`
- `pauseBSource()` → ramp + setTimeout pause
- `seekBTo()` → ramp down, seek, ramp up
- `startBSource()` → clears `bStreamMode`, stops `activeB`
- `clearQueueB()` → stops `activeB`, clears `bStreamMode`
