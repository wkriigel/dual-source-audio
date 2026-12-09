# Gapless Playback — Implementation Reference

*Current implementation. Read this before touching deck audio code.*

---

## Status

**Implemented on both decks; on-device verification remains pending for the unified engine.** The engine is unified: every function takes a deck id (`'a'` | `'b'`) and operates on that deck's state via the `getDeck(deck)` accessor. State variables are per-deck (`aBuffer`/`bBuffer`, `aSource`/`bSource`, `gainAFade`/`gainBFade`, etc. — listed in `CLAUDE_CONTEXT.md`). The engine concatenates trimmed tracks to avoid event-loop delays at the track boundary. See `CLAUDE_CONTEXT.md` for pending device checks.

| Scenario | Solution | Status |
|---|---|---|
| Natural transition | Concat buffer (see below) | ✅ |
| Play from pause/cold | 15ms fade-in via the deck's fade gain | ✅ |
| Pause / stop | `setTargetAtTime(0, t, 0.003)` + `stop(t+0.015)` | ✅ |
| Next / Prev (manual skip) | Crossfade handoff via the deck's fade gain | ✅ |
| Seek (±30s or drag) | `seekTo(deck)` → `startSource(deck, newPos, true)` | ✅ |
| Lock screen resume | Media session 'play' calls `startSource(deck)` (stream-mode branch for long tracks) | ✅ |
| Very long track (>10 min) | Stream fallback via the deck's `<audio>` element + stream gain | ✅ |

---

## The Two Root Problems

**Problem 1 — Encoder silence:** LAME and similar encoders pad audio with silence at the start and end of each file (~576 samples delay at start, ~288–576 padding at end). Without removing it, tracks have an audible gap of ~20–30ms at every boundary.

**Problem 2 — JS event loop scheduling:** Switching `<audio>` elements via the `ended` event introduces a gap because the JS event loop fires behind the audio render thread. On iOS this gap is 50–200ms.

Both decks use `AudioBufferSourceNode` to avoid event-loop switching at the boundary, with PCM trimming to remove encoder silence when metadata or the heuristic detects it.

---

## Architecture — Natural Transition

### Encoder delay trimming (`fetchAndDecode`)

Every track is decoded by `decodeAudioData`, then trimmed via `trimBuffer(decoded, delay, total)`.

Trim source priority:
1. **Server `/gapless` endpoint** — `music-metadata` reads `iTunSMPB` ID3 tag or `format.encoderDelay/encoderPadding`. Returns `{ encoderDelay, encoderPadding, totalSamples, source }`. Source will be `'iTunSMPB'` or similar string.
2. **LAME binary header** (`parseLameGapless`) — client-side: parses raw `arrayBuf` bytes before `decodeAudioData` transfers it. Finds Xing/Info frame → LAME extension at xingPos+120 → bytes 19-21 encode delay (high 12 bits) and padding (low 12 bits). Returns `{ delay, padding }` or null.
3. **Heuristic PCM scan** — fallback when neither source has metadata. Scans first/last 1200 samples for amplitude < 0.02 (threshold above LAME ringing ~0.001 but below real audio onset ~0.1+). Logged as `source: 'heuristic'`.

The `decoded` log event records which source was used and the delay/padding values extracted.

### Concat buffer (`tryScheduleNext`)

Called when the next track is ready and at least 0.5s remains in the current track. Builds a single `AudioBuffer` containing both trimmed tracks, then plays continuously through the track boundary.

```
concat = [track N (trimmed)] + [track N+1 (trimmed)]
total length = buf.length + nxt.length
```

The concat source takes over from the current source with a 15ms fade-gain handoff. There is no new source start at the track boundary itself.

The current unified engine copies the tracks directly, without blending their boundary. Commit `8506656` removed the earlier 64-sample overlap-add implementation during engine unification; Git history does not establish why. Boundary click behavior needs device verification.

### Concat boundary timer — track state handoff

Per-deck `aConcatBoundaryTime`/`bConcatBoundaryTime` = track start time + duration (the audioCtx time when track N+1's content begins in the concat buffer — position `buf.length` in the concat maps to this time).

A `setTimeout` (`aConcatBoundaryTimer`/`bConcatBoundaryTimer`) fires ~100ms before the boundary time, calling `onConcatBoundary`:
- Updates the deck's buffer, duration, track start time, and track index
- Triggers `preloadNextBuffer(deck)` for the next-next track
- Updates UI (title, track count, album art)

The concat source continues playing uninterrupted through the boundary.

### Cleanup invariant

The deck's concat boundary timer must be cleared any time its source is replaced:
- `startSource` — clears at entry
- `pauseSource` — clears at entry
- `clearQueueA` / `clearQueueB` — clears at entry
- Jump-to-track — clears before loading new track

---

## Earlier Approaches and Findings

### Earlier 64-sample overlap-add implementation

Commit `394f92b` blended the tail of track N with the head of track N+1 using `cos(t × π/2)` and `sin(t × π/2)` weights. The result was `buf.length + nxt.length - xLen` samples long, with `xLen` capped at 64. This was present on Deck 2 before engine unification and is not in the current implementation.

**Why 64 samples:** boundary_waveform logs across 59 transitions show median amplitude jump of 0.049, p90 of 0.18. Equal-power blend at any xLen > 1 eliminates discontinuity. 64 samples (1.5ms) is the minimum that's inaudible as a blend artifact; larger values create perceptible "flutter" as both tracks are simultaneously present.

### Pre-scheduled separate source

Original approach: pre-schedule a second `AudioBufferSourceNode` with `bNextSource.start(endTime)`. Eliminated the JS event loop gap (Problem 2) and worked for manual navigation.

**Rejected because:** iOS WebKit emits a hardware-level transient when any `AudioBufferSourceNode.start()` fires at a scheduled time, regardless of gain automation. A 50ms diagnostic gain ramp was verified to be correctly scheduled but the click persisted. The transient is below the signal chain, not within it.

### 50ms / 15ms gain ramp at endTime

Attempted to mask the hardware transient with an aggressive gain ramp around `endTime`. Verified the ramp was correctly scheduled (log confirmed). Click persisted at the same amplitude. Confirms the transient is not gain-controllable.

### V-dip crossfade at concat boundary (128 samples each side)

After the concat buffer approach eliminated hardware transients, a residual click remained from PCM waveform discontinuity at the join point (last sample of track N ≠ first sample of track N+1). A cosine fade-out (last 128 samples of N) and fade-in (first 128 samples of N+1) were applied in-place. Eliminated the click.

**Rejected because:** creates a 12ms V-dip (volume dips to zero and back). Perceptible as a "vinyl pop" artifact on sustained ambient content. The earlier overlap-add implementation superseded this at the time.

### Heuristic PCM trim threshold 0.001

First attempt at detecting encoder silence without server metadata. Threshold too low — LAME psychoacoustic ringing at samples 7–575 reaches ~0.001 amplitude, causing the scan to stop early for some tracks (e.g., track 36 got delay:7, track 42 got delay:0 instead of the correct ~574). Produced incorrect trim, leaving silence in the concat buffer.

**Replaced by:** threshold 0.02 (above ringing, below real audio onset ~0.1+).

### LAME binary header parser — file layout mismatch

Implemented `parseLameGapless` to read encoder delay/padding directly from Xing/LAME bytes. Parser is structurally correct (correct offsets: xingPos+120 for LAME extension, bytes 19-21 for gapless data). However, the files used in testing did not have a LAME extension tag — the Xing/Info frame exists but the 4 bytes at offset 120 are not "LAME". Parser returns null for all tracks, heuristic fallback runs instead. Parser kept in code — correct for properly LAME-tagged files.

---

## Key Invariants

- The deck's fade gain (`gainAFade`/`gainBFade`) is the only declicking mechanism for `AudioBufferSourceNode` sources. Never start or stop without coordinating it.
- The deck's stream gain (`gainAStream`/`gainBStream`) is the equivalent for stream mode (`<audio>` element for tracks >10 min).
- `cancelScheduledValues(t)` in `startSource` cancels any pending gain schedules — correct when user navigates manually.
- `AudioBufferSourceNode` is one-shot: cannot pause or restart. Every seek creates a new source node.
- The deck's concat boundary timer must be cleared whenever its source is replaced.

---

## Diagnostic Log Events

All events appended to `logs/gapless-debug.jsonl`. Client POSTs via `/log`. The file rotates to `gapless-debug.jsonl.1` when it exceeds 5MB (one previous generation kept).

| Event | When | Key fields |
|---|---|---|
| `decoded` | After each `fetchAndDecode` | `file`, `delay`, `padding`, `total`, `duration`, `source` (`lame_header`/`heuristic`/null) |
| `boundary_waveform` | At `tryScheduleNext` | `lastAbs`, `firstAbs`, `last8`, `first8` — PCM amplitudes on each side of the join point |
| `next_scheduled` | Concat buffer created | `technique: 'concat_buffer'`, `concatLen`, `boundaryAt`, `timeUntil` |
| `concat_boundary` | `onConcatBoundary` fired | `newTrackIdx`, `audioCtxNow` |
| `ended_fired` | Concat source exhausted | `delta` (should be <5ms vs expected end) |
| `track_started` | `startSource` completed | `hadSource`, `startAt`, `ctxState` |
| `pause` | `pauseSource` called | `position`, `ctxState` |
| `stream_mode_start` | Long track started in stream mode | `deck`, `trackIdx`, `duration` |
| `mediasession_play` | Lock screen play pressed | `resumeA`/`resumeB`, buffer presence |
| `preload_skip_long` | Next track >10 min, preload skipped | — |

**Interpreting `boundary_waveform`:**
- `lastAbs` near zero (< 0.01): end of track N is already silent — trimming may be over-aggressive
- `firstAbs` near zero (< 0.01): start of track N+1 is still silent — trimming missed silence
- Both > 0.05: real audio at both sides of the join; the current direct concatenation may leave a waveform discontinuity

---

## Stream Mode (Tracks >10 min)

Tracks too long to decode into memory use the deck's `<audio>` element (`audioA` / `activeB`) routed through `gainAStream`/`gainBStream` → the deck's mix gain. All element play/pause/seek ops ramp the stream gain to prevent clicks. Gapless is not achieved for the boundary to/from a long track — a gap is acceptable.

`aStreamMode`/`bStreamMode` is true while streaming. All deck state ops check this first:
- `getCurrentTime(deck)` → element `currentTime`
- `pauseSource(deck)` → ramp + setTimeout pause
- `seekTo(deck)` → ramp down, seek, ramp up
- `startSource(deck)` → clears stream mode, stops the element
- `clearQueueA()` / `clearQueueB()` → stops the element, clears stream mode
