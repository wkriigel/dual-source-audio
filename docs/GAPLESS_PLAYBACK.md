# Gapless Playback — Problem Analysis and Implementation Plan

*Working document. Start here before touching any code. Updated as understanding improves.*

---

## Current Implementation Status (2026-05-28, session 2)

All four chunks from the plan are complete. Player B uses `AudioBufferSourceNode` with trimming. Natural track transitions use a **concat buffer** approach to avoid hardware transients (see below).

### Scenario Inventory

| Scenario | Cause | Solution | Status |
|---|---|---|---|
| Natural transition — gap | Problem 2: JS event loop scheduling delay | Pre-schedule next source via Web Audio timeline | ✅ Fixed — `ended_fired.delta` now <5ms |
| Natural transition — click (CBR MP3, no gapless metadata) | iOS hardware transient at `AudioBufferSourceNode.start()` — gain ramps confirmed irrelevant | Concat buffer: one node plays both tracks, no `start()` at boundary | ⚠️ Implemented, pending device test |
| Natural transition — click (iTunSMPB files) | None expected — `trimBuffer` removes encoder silence | `trimBuffer` applied after decode | ✅ Handled |
| Play from pause/stop | Instantaneous gain step on source start | `linearRampToValueAtTime(1, startAt + 0.015)` in `startBSource` | ✅ Fixed |
| Pause/Stop | Source ending abruptly | `setTargetAtTime(0, t, 0.003)` + `stop(t + 0.015)` | ✅ Fixed |
| Next (skip) | Old source not faded out before new source starts | `hadSource=true` path: fade out, start new source 15ms later | ✅ Fixed |
| +30s / -30s seek | Same as skip | `seekBTo` → `startBSource(newPos, true)` | ✅ Fixed |
| Drag seek bar | Same as skip | `seekBTo` → `startBSource(newPos, true)` | ✅ Fixed |
| Prev (to different track) | Track starts with non-zero amplitude + short ramp | 15ms fade-in ramp | ✅ Fixed |
| Lock screen resume (Player B) | Media session 'play' called `activeB.play()` instead of `startBSource` | Fixed handler to use `startBSource(bPauseOffset ?? 0, true)` | ✅ Fixed |
| Stream mode (>10 min) clicks | `activeB` connected directly to `gainNodeB` — no gain control | `gainBStream` GainNode inserted; all `activeB.play()` ramp 0→1 | ✅ Fixed |
| Very long track (>10 min) | OOM in `decodeAudioData` on iOS | `activeB` stream fallback via `gainBStream` | ✅ Correct approach |

### The Concat Buffer Approach (Natural Transitions)

**Problem diagnosed (2026-05-28):** Boundary analysis confirmed encoder silence (sample ~576) is correctly covered by any gain ramp. A 50ms diagnostic fade-in was verified scheduled correctly. Yet the click persisted. Logs showed no `clip_detected` at the `gapless_swap` boundary. Conclusion: iOS WebKit emits a hardware-level transient at `AudioBufferSourceNode.start()` time regardless of gain state — it's below the signal chain, not within it.

**Solution:** `tryScheduleNext` now:
1. Builds a single `AudioBuffer` containing `bBuffer` samples followed by `bNextBuffer` samples
2. Crossfades from the current `bSource` to this concat source (15ms, content identical at crossover)
3. Sets a `bConcatBoundaryTimer` to fire `onConcatBoundary()` ~100ms before the track boundary
4. `onConcatBoundary` updates `bBuffer`, `bDuration`, `bTrackStartTime`, `trackIdxB`, triggers preload of next-next track

No `AudioBufferSourceNode.start()` fires at the track boundary — the same node traverses it. The hardware transient (if any) occurs at concat source creation time, masked by the crossfade.

**New state variables:** `bConcatBoundaryTimer` (setTimeout handle), `bConcatBoundaryTime` (audioCtx time of boundary).

**Cleanup:** `bConcatBoundaryTimer` must be cleared in `startBSource`, `pauseBSource`, `clearQueueB`, and jump-to-track path.

### Key Invariants

- `gainBFade` is the ONLY mechanism for declicking of `AudioBufferSourceNode` sources. Never start or stop without coordinating it.
- `gainBStream` is the equivalent for stream mode (`activeB` HTMLAudioElement).
- `cancelScheduledValues(t)` in `startBSource` cancels any pending gain schedules — correct when user navigates manually.
- `bConcatBoundaryTimer` must be cleared whenever `bSource` is replaced (any `startBSource` call).

---

## Troubleshooting Rubric — Audio Clips / Clicks

When a new clip appears after a change, work through this before touching code:

### Step 1 — Identify which action causes it
Test each independently: natural transition, play, pause, stop, prev, next, +30s, -30s, drag seek. Clips from different actions have different root causes.

### Step 2 — Read the log
Look for the action's `btn_click` event, then the resulting `track_started` or `pause_b`. Check:
- `ctxState` — should be `'running'`. If `'suspended'` or `'interrupted'`, the AudioContext was not resumed first.
- `hadSource` in `track_started` — `true` means the old-source fade-out path ran; `false` means it didn't.
- `startAt` — for `hadSource=true`, should be `now + 0.015`. If equal to `now`, the delay is missing.
- `ended_fired.delta` — >5ms means the pre-scheduled source missed and `advanceB()` was called instead of `gapless_swap`.

### Step 3 — Identify the cause category

| Category | Symptom | Fix |
|---|---|---|
| Instantaneous gain step | Click correlates to exact action, same amplitude every time | Add `linearRamp` or `setTargetAtTime` before gain change |
| Source overlap | Two tracks audible simultaneously then click | Delay new source start by at least fade-out duration (`now + 0.015`) |
| Waveform discontinuity | Click loudness scales with track volume; tracks starting with audio at t=0 are worse | Crossfade on `gainBFade` at boundary |
| Gain schedule race | Click only on rapid actions or after seeks | `cancelScheduledValues` before setting new schedule; check `hadSource` flag is correct |
| AudioContext not running | Silence rather than click, or action has no effect | Always `await resumeWithFade()` before `startBSource` in user-triggered paths |

### Step 4 — Verify without guessing
Add `postLog` to confirm which gain values are scheduled at the time of the click. Don't assume — the AudioContext timeline and the JS event loop decouple in non-obvious ways on iOS.

---

## Acceptance Criterion

**Zero perceptible gap for continuous music split into tracks.**

The hard case is not a track that naturally fades out — it's a single piece of music encoded across multiple files where the music does not stop at track boundaries. Live albums, classical movements, concept albums. In this scenario any gap is wrong. "Smaller gap" is not a valid outcome for this use case. The test is: listen to a continuous piece. The transition should sound identical to scrubbing across the boundary manually with no pause.

This criterion also defines where the solution needs to work: within an album, on Player B. Inter-album transitions do not require gapless. Player A (audiobooks) is explicitly out of scope unless memory proves acceptable.

---

## The VLC / foobar2000 Comparison

VLC has a gap. foobar2000 doesn't. Same files. This is the most useful data point.

foobar2000 is the reference implementation for gapless playback. It reads a small metadata block embedded in the file and uses it to trim silence that the encoder added. The gap is not inherent to the format — it's a consequence of how audio encoders work, and it's solvable if you read the right metadata.

This means: **the problem is known, well-documented, and has a standard solution.** We're not inventing anything.

---

## The Two Separate Problems

There are two distinct sources of the gap. They have different solutions and both need to be addressed.

### Problem 1 — Encoder Delay and Padding

Audio encoding is block-based. Encoders add silence at the start and end of each file to complete partial frames:

- **Encoder delay**: silence added at the start. Typically 576–1152 samples. At 44.1kHz, ~13–26ms.
- **Encoder padding**: silence added at the end to complete the final frame. Typically 0–1152 samples.
- **Combined gap at each track boundary**: padding of track N plus delay of track N+1. Up to ~52ms, typically 20–30ms.

This is audible precisely in the hard case: continuous music split into tracks. The music doesn't stop, but the encoded file has silence baked in. Without reading the gapless metadata, any player will play silence it shouldn't.

### Problem 2 — `<audio>` Element Scheduling Gap

Even without encoder silence, switching from one `<audio>` element to another introduces a gap. The `ended` event fires in the JavaScript event loop, which is behind the audio rendering thread. By the time `.play()` is called on the next element, at least one audio render block has elapsed (~3ms), often more on iOS (~50–200ms depending on app state).

Pre-buffering (already implemented) eliminates network latency but does not eliminate this scheduling gap. The two elements don't share a timeline.

**These problems compound.** Solving only one of them is not sufficient for the acceptance criterion.

---

## What foobar2000 Does (The Reference)

1. Reads the **gapless metadata** embedded in the file — either a stream header (LAME Xing/Info, Fraunhofer VBRI) or the **`iTunSMPB`** ID3v2 tag.
2. Extracts three values: `encoderDelay` (samples to skip at start), `encoderPadding` (samples to skip at end), `totalSamples` (valid sample count).
3. Decodes the audio, starts playback at `encoderDelay`, stops after `totalSamples`.
4. Schedules the next track to begin at exactly that stopping point — no event loop involved.

The result is sample-accurate gapless playback from files that would otherwise have audible gaps.

---

## Gapless Metadata Sources

Two standard locations carry gapless information. The server reads both and returns whichever is present. The client never needs to know which path was used.

### `iTunSMPB` ID3v2 Tag

Written by many encoders (not just iTunes — LAME and others write it). Present in the ID3 header, readable without parsing the audio stream. Format:

```
00000000 00000210 000004C0 000000001DEAA0
[zero]   [delay]  [padding] [totalSamples]
```

All fields are hex. This is the preferred source: format-agnostic, present in CBR and VBR files, readable cheaply.

### Encoder-Specific Stream Headers (Xing/Info/VBRI)

Embedded in the first audio frame rather than ID3 tags. Different encoders write different formats; reading these requires parsing the stream header. `music-metadata` may expose these automatically via `format.encoderDelay` / `format.encoderPadding`.

### Discovery Order

```
1. Check native ID3 tags for iTunSMPB → parse hex fields
2. Check music-metadata format.encoderDelay / format.encoderPadding (may be parsed from stream header)
3. Return null → client knows metadata is absent, trims nothing
```

### When Metadata Is Absent

If a file has no gapless metadata, Problem 1 cannot be solved for that file. "Falling back to no trimming" means the encoder silence plays — which fails the acceptance criterion for continuous music. This is not a graceful degradation for the hard case. It's only acceptable for:

- Tracks that are genuinely isolated (not part of a continuous recording)
- Inter-album transitions (not in scope for gapless anyway)
- Edge cases where the user loads a file that was encoded without gapless tagging

The library files need to actually have gapless metadata for any of this to work. **The earliest test is to build the endpoint and see what comes back from real files.** No manual file inspection — the endpoint logs what it finds.

---

## Plan Review — Domain-Agnostic Rubric

Eight questions to apply to any technical plan in unfamiliar territory. Answers follow each question.

### 1. What are we assuming that hasn't been verified?

- **`music-metadata` exposes gapless fields for the files in this library.** Not verified. The endpoint hits real files and tells us. If it returns null for everything, the whole approach changes.
- **Encoder delay is constant per album (directory).** Reasonable — files encoded in the same session with the same settings will have the same delay. But a mixed-provenance directory (files from different rips) could break this. Low risk; the directory-level cache is a simplification, not a hard requirement.
- **210MB peak memory is acceptable on iPhone.** Not verified. Needs real-device testing. iOS is more aggressive about memory reclamation than desktop.
- **Problem 2 (scheduling gap) is audible after Problem 1 (encoder silence) is fixed.** Unknown until tested. If Problem 1 was the dominant contributor and Problem 2 is below perceptual threshold, trimming alone might be sufficient. If Problem 2 is real on iOS, pre-scheduling is required.
- **Safari's `decodeAudioData` does not trim encoder silence automatically.** Chrome does. Safari is untested. If Safari trims automatically, manual trimming is still correct — it would trim zero samples when Safari has already trimmed, which is fine.

### 2. What is the earliest and cheapest test that could invalidate the approach?

**Build the `/gapless` endpoint first. Hit it with real files. Read the response.**

If the files return valid metadata → proceed with confidence.
If the files return null → the approach breaks at the metadata layer. Need to investigate why (files ripped without gapless tagging?) and whether manual stream parsing is necessary.

This is a 30-minute server task with a binary outcome. Everything after this step depends on it.

### 3. Are stages reversible, or does Stage 1 commit us to the full architecture?

Switching Player B to `AudioBufferSourceNode` is a significant architectural change — seek, stop, state save, and all event listeners change. However:
- Player A remains on `<audio>` elements throughout. No risk there.
- If AudioBufferSourceNode proves too complex or memory-limited, Player B can revert to `<audio>` elements. The dual-element pre-buffering already in place would remain.
- Stage 1 (server endpoint) is fully reversible and standalone.
- Stage 2 (AudioBufferSourceNode without trimming) is the first irreversible step, but it's still scoped to Player B only.

Stages don't trap us; they do require accepting the `AudioBufferSourceNode` architecture for Player B at Stage 2.

### 4. What is the strict acceptance criterion per stage?

| Stage | Criterion | Pass / Fail |
|---|---|---|
| 1. `/gapless` endpoint | Returns non-null for a real album track | Null = fail, investigate before proceeding |
| 2. AudioBufferSourceNode (no trimming) | Gap reduced. Problem 2 visibly addressed. | A measurable improvement is expected; exact threshold TBD after Stage 1 |
| 3. Trimming added | Zero perceptible gap on a continuous-recording test album | "Better" is not passing; "imperceptible" is passing |
| 4. Pre-scheduled overlap | No regression. Same imperceptible gap under adverse conditions (iOS background, lock screen return) | Regression = fail |

Stage 3 is where the acceptance criterion applies fully. Stages 1–2 are diagnostic.

### 5. What unhandled cases exist?

- **Files without gapless metadata**: can't fix Problem 1; gap remains. Document this — it's expected, not a bug.
- **Rapid user skips**: user skips tracks faster than decode completes. Need to cancel in-flight fetches and decodes. Not handled in current plan.
- **Long audiobook chapters on Player A**: 30–90 min decoded = 630MB+. Player A stays on `<audio>` elements; this is already noted but not explicitly guarded in the implementation steps.
- **Decode takes longer than track**: if a track is short and decodes slower than it plays (unlikely but possible on low-end hardware), the next source is not ready when needed. The pre-scheduling trigger (start decoding when N has ~10s left) should prevent this, but no fallback is defined if decoding is still in progress at the trigger.
- **Browser tab backgrounded during decode**: iOS may throttle or kill background JS. Decode may fail or stall. Current plan doesn't address this.
- **Queue cleared or deck stopped mid-schedule**: scheduled sources must be cancelled. Already implied in Step 7 of implementation order, but not specified — `source.stop()` on any pending scheduled sources.

### 6. What hidden system coupling exists?

Switching Player B from `<audio>` elements to `AudioBufferSourceNode` touches:

- **Seek**: currently `activeB.currentTime = value`. Becomes: stop source, create new source node, `source.start(audioCtx.currentTime, seekOffsetSeconds)`, recalculate end time, reschedule next.
- **Pause/resume**: `<audio>` has `.pause()` / `.play()`. `AudioBufferSourceNode` is fire-and-forget — you can't pause it. Pause requires `audioCtx.suspend()` or `gainNode.gain.setValueAtTime(0, ...)`. Resume requires `audioCtx.resume()` or a new source node with an offset. The current `audioCtx.suspend()` / `audioCtx.resume()` pattern will still work if that's the mechanism, but it affects both decks — Player A pauses too.
- **State save/restore**: currently saves `activeB.src` and `activeB.currentTime`. Needs to save track index and playback offset in seconds (calculated from AudioContext timeline).
- **Progress bar / time display**: `updateSeekVisualB` uses `activeB.currentTime` and `activeB.duration`. Both need replacement — progress is `audioCtx.currentTime - trackBStartTime`, duration is `trimmedBuffer.duration`.
- **Media session handlers**: `seekto` action sets `activeB.currentTime`. Needs to go through the seek procedure above.
- **Queue clear / deck stop**: `activeB.src = ''` becomes `currentBSource.stop(); currentBSource = null`.
- **`onstatechange` on AudioContext**: already in the codebase — shared between decks. No change needed there.
- **Meters**: read `activeB` as a media element source. The AudioContext graph stays the same — the gain node and analyser chain don't change, only the source going into them.

This is substantial coupling. Factor it into time estimates. Seek alone is a day of work.

### 7. Are we solving the problem or a symptom?

The gaps are the problem. We're solving them at the right layer — the audio scheduling pipeline. The alternative approaches (MSE, Web Codecs) are either less viable on iOS or not yet available. The `AudioBufferSourceNode` approach is what foobar2000 does conceptually (pre-schedule, sample-accurate).

One thing to verify: is Problem 2 (scheduling gap) real for this app specifically, or is it only theoretical? If the pre-buffering implementation already calls `.play()` on the next element very close to the `ended` event and iOS's event loop happens to be fast enough, maybe Problem 2 is 5ms not 200ms. We'll know after testing with trimming only (Stage 3) — if the gap is imperceptible at that point, pre-scheduling (Stage 4) is optional.

### 8. What would we have to believe for the simpler approach to work?

The simpler approach: keep `<audio>` elements, just trim encoder silence by loading the audio as an ArrayBuffer, slicing off the delay/padding bytes at a frame boundary, and creating a Blob URL to feed to the `<audio>` element.

For this to work we'd need to believe:
- The `<audio>` element scheduling gap (Problem 2) is below ~5ms on iOS. Evidence says it's often 50–200ms. This is likely false for iOS.
- Frame-boundary byte-slicing is easy to implement without a full MP3 parser. False — MP3 frames are not at fixed byte offsets in VBR files.

The simpler approach doesn't work because Problem 2 alone fails the acceptance criterion on iOS, and byte-slicing is not simpler than `decodeAudioData`. The `AudioBufferSourceNode` architecture is the right call.

---

## Solution Options

### Option A — `AudioBufferSourceNode`, No Trimming

Fetch full file, `decodeAudioData`, schedule via `source.start(endTimeOfPreviousTrack)`.

- **Solves**: Problem 2 (scheduling gap)
- **Does not solve**: Problem 1 (encoder silence)
- **Note**: Safari may trim automatically in `decodeAudioData`. If so, this is sufficient without manual trimming. Unknown until tested — but manual trimming is still safer.
- **Memory**: ~105MB per track decoded; ~210MB peak (two tracks)

### Option B — `AudioBufferSourceNode` + Manual Trimming

Fetch gapless metadata → decode → trim `AudioBuffer` → schedule.

```js
function trimBuffer(buffer, delayFrames, totalFrames) {
  const out = new AudioBuffer({
    length: totalFrames,
    numberOfChannels: buffer.numberOfChannels,
    sampleRate: buffer.sampleRate
  });
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const src = buffer.getChannelData(ch).subarray(delayFrames, delayFrames + totalFrames);
    out.copyToChannel(src, ch);
  }
  return out;
}
```

- **Solves**: both problems
- **Memory**: same as A
- **Correctness**: sample-accurate regardless of browser behavior

### Option C — `AudioBufferSourceNode` + Trimming + Pre-Scheduled Overlap

Pre-schedule the next track's source before the current one ends. Removes the event loop entirely from the transition:

```js
const trackNEndTime = trackNStartTime + trimmedBufferN.duration;
sourceN1.start(trackNEndTime); // scheduled on the AudioContext timeline
```

- **Solves**: both problems, maximally robust
- **Adds**: managing concurrent scheduled sources, cancellation on skip/seek
- **This is the foobar2000-equivalent approach**

### Option D — Media Source Extensions

Append MP3 data into a SourceBuffer feeding a single `<audio>` element. Solves Problem 2 by making the stream continuous. Does not solve Problem 1 without also reading gapless metadata and splicing at exact frame boundaries. MP3 support in MSE is inconsistent across browsers; iOS MSE support has been historically unreliable. More complexity than Option C for worse results. **Not recommended.**

### Option E — Web Codecs AudioDecoder

Frame-accurate decode with control over which frames to output. Not available on iOS Safari as of 2026. **Not viable for primary target.**

### Option F — Crossfade

Volume ramp at track boundaries. Not gapless — just less jarring. Fails the acceptance criterion for continuous music. **Only as last resort if Options A–C prove too complex.**

---

## Recommended Staged Approach

### Stage 1 — Verify Metadata (Build `/gapless` Endpoint)

Add `/gapless?root=X&path=Y` to the server. Use `music-metadata` to check `iTunSMPB` in native ID3 tags; fall back to `format.encoderDelay`/`format.encoderPadding` if exposed. Log the raw result for a real file.

**Valid outcomes:**
- (a) Metadata found → Stage 2 confirmed viable. Proceed.
- (b) Metadata absent for all files → Problem 1 cannot be solved without deeper parsing. Re-evaluate: manual Xing header parsing, or accept that the library files weren't encoded with gapless support. Do not proceed to Stage 2 until this is resolved.

**This stage is standalone.** It doesn't touch the client or change playback behavior.

### Stage 2 — AudioBufferSourceNode on Player B (No Trimming Yet)

Replace Player B's playback with `AudioBufferSourceNode`. Fetch → `decodeAudioData` → `source.start(endTimeOfPrevTrack)`. No trimming yet.

**Valid outcomes:**
- (a) Gap is measurably reduced or inaudible → Problem 2 was dominant; trimming may finish the job
- (b) Gap remains obviously audible → Problem 1 (encoder silence) is the dominant issue; trimming required in Stage 3

This stage is diagnostic. It tells us the relative contribution of the two problems.

**System changes required**: seek, pause, state save, progress bar, media session seek, queue clear — all need updating for Player B. This is the major work item.

### Stage 3 — Add Trimming

Read gapless metadata (from Stage 1 endpoint). Implement directory-level `encoderDelay` cache (see below). Trim decoded buffers before scheduling.

**Valid outcomes:**
- (a) Gap is imperceptible on continuous-recording test → **acceptance criterion met**
- (b) Residual gap remains → Problem 2 is still contributing despite pre-buffering. Proceed to Stage 4.
- (c) Trimming is wrong (audible click at boundary) → trim values are incorrect; investigate metadata parsing

### Stage 4 — Pre-Scheduled Overlap (Option C)

Compute `endTime` of current track precisely. Schedule next track's source node before `ended` fires. This removes the JS event loop from the transition.

**Valid outcomes:**
- (a) Imperceptible gap confirmed under adverse conditions (iOS background, lock screen return) → done
- (b) Regression from Stage 3 baseline → find bug in scheduling math

Stage 4 may not be necessary if Stage 3 passes the acceptance criterion reliably.

---

## Practical Simplification — Directory-Level Caching

Every album lives in its own directory. Gapless is only needed within an album.

| Value | Scope | Why |
|---|---|---|
| `encoderDelay` | Per album (directory) | Constant for all files encoded in the same session with the same settings |
| `encoderPadding` | Per track | Depends on the length of that specific file |
| `totalSamples` | Per track | Varies per file |

**Caching strategy:**
1. When a new directory is entered, read gapless metadata from track 1 of that directory.
2. Cache `encoderDelay` at the directory level (`Map<dirPath, number>`).
3. For each subsequent track, read only `encoderPadding` and `totalSamples`.
4. When directory changes (detected via `folder` field on queue items), invalidate delay cache and re-read from track 1.

**Risk at album boundaries:** cache holds the previous album's `encoderDelay` until track 1 of the new album is read. This means the first track of a new album may be trimmed by a slightly wrong delay value. Since there's no gapless requirement between albums, this is harmless — the error corrects on the first track of the new album.

**Fallback chain:**

```
encoderDelay:   directory cache → read from current track → 0 (no trimming at start)
encoderPadding: read from current track → 0 (no trimming at end)
totalSamples:   read from current track → (audioBuffer.length - encoderDelay - encoderPadding)
```

When `encoderDelay = 0` and `encoderPadding = 0`, the trim function is a no-op and behavior is identical to Option A.

---

## Memory Strategy

Two decoded `AudioBuffer`s in memory at once: currently playing and next (pre-decoded for scheduling). Once the next track becomes current, the previous buffer is released.

- 5-min stereo 44.1kHz float32 = ~105MB
- Two tracks = ~210MB peak

For long audiobook chapters (30–90 min): 630MB–1.89GB decoded. **Player A stays on `<audio>` elements.** Chapters have natural silence at boundaries anyway. Apply gapless only to Player B.

Memory pressure on iPhone needs real-device testing via Safari Web Inspector — don't assume it's fine.

### Duration Cap

Skip the `AudioBufferSourceNode` path for any track longer than **10 minutes**. Fall back to the pre-buffered `<audio>` element (gapless not achieved, but no regression). Use `format.duration` from the `/gapless` response — already read by `music-metadata`, free.

- 10 min decoded ≈ 210MB per buffer, 420MB peak — acceptable
- Music tracks are almost never this long; the cap guards against ambient/DJ edge cases
- When a track exceeds the cap, log it: `{ event: 'gapless_skipped', reason: 'duration_cap', duration }`

---

## Seeking in `AudioBufferSourceNode`

`AudioBufferSourceNode` doesn't support repositioning once started. To seek:

1. `currentBSource.stop()`
2. Cancel any pre-scheduled next source
3. Create a new `AudioBufferSourceNode` from the same `AudioBuffer` (no re-fetch)
4. `newSource.start(audioCtx.currentTime, seekOffsetSeconds)`
5. Update `trackBStartTime = audioCtx.currentTime - seekOffsetSeconds`
6. Recalculate `trackBEndTime` and pre-schedule next track

Progress is calculated as `audioCtx.currentTime - trackBStartTime` rather than from the source node directly.

---

## iOS Safari Notes

- `decodeAudioData` requires the full `ArrayBuffer` — no streaming decode. Confirmed limitation.
- `AudioBufferSourceNode` works correctly on iOS.
- Whether Safari's `decodeAudioData` auto-trims LAME gapless metadata: **unknown**. Manual trimming handles both cases — if Safari already trimmed, the metadata values are zero and trimming is a no-op.
- `AudioBuffer` constructor: supported iOS Safari 14.1+.
- Memory pressure: test on device. iOS reclaims aggressively.
- `audioCtx.suspend()` / `resume()` affects all decks. Pause on Player B will also pause Player A. This is the current behavior and doesn't change with AudioBufferSourceNode.

---

## Diagnostic Logging

All diagnostic events write to `logs/gapless-debug.jsonl` (one JSON object per line, server-appended). The file is readable directly — no UI needed. Clear it before a test session.

**Server emits** (from `/gapless` endpoint):
```json
{"ts":"...","event":"gapless_query","file":"track01.mp3","source":"iTunSMPB","encoderDelay":576,"encoderPadding":1152,"totalSamples":9876543,"duration":223.8}
{"ts":"...","event":"gapless_query","file":"track01.mp3","source":"null","duration":223.8}
{"ts":"...","event":"gapless_error","file":"track01.mp3","error":"..."}
```

**Client POSTs to `/log`** (timing events during playback):
```json
{"ts":"...","event":"track_scheduled","deck":"b","trackIdx":2,"scheduledStartTime":1234.56,"trimDelay":576,"trimPadding":1152}
{"ts":"...","event":"track_started","deck":"b","trackIdx":2,"audioCtxNow":1234.562,"delta":0.002}
{"ts":"...","event":"ended_fired","deck":"b","trackIdx":2,"audioCtxNow":1234.561,"expectedEnd":1234.560,"delta":0.001}
{"ts":"...","event":"gapless_skipped","deck":"b","trackIdx":2,"reason":"duration_cap","duration":742.1}
```

**Key measurements to read:**
- `ended_fired.delta`: how late the `ended` event fires relative to the calculated end time — quantifies Problem 2. >10ms means pre-scheduling is needed.
- `track_started.delta`: difference between `scheduledStartTime` and actual start — should be ~0.
- Gap = (track N+1 `scheduledStartTime`) − (track N `expectedEnd`) — should be 0.0 after trimming works.

---

## Build Chunks

### Chunk 1 — Server Endpoints (no audio changes) ← build now

- `logs/gapless-debug.jsonl` auto-created at server start
- `/gapless?root=X&path=Y` — reads `music-metadata`, checks `iTunSMPB` then `format.*` fields, returns `{ encoderDelay, encoderPadding, totalSamples, duration, source }` or `{ source: null, duration }`, logs the result
- `/log` — accepts `POST` JSON body, appends timestamped entry to same log file

**Test:** hit `/gapless` with a real album track URL in the browser, read `logs/gapless-debug.jsonl`. Binary outcome: metadata present or not. This is the prerequisite gate — nothing else proceeds until this passes.

---

### Chunk 2 — Player B AudioBufferSourceNode + client timing

Replace Player B's playback with `AudioBufferSourceNode`. No trimming yet. Client POSTs timing events at track boundaries.

Changes: fetch→decode→schedule, seek, pause, progress bar, state save, media session seek, queue clear — all for Player B only. Player A untouched.

Duration cap applies here: if `duration > 600`, skip to `<audio>` path and log `gapless_skipped`.

**Test:** listen to a continuous album on Player B; read log for `ended_fired.delta` values. Determines whether Problem 2 alone was dominant and whether pre-scheduling (Chunk 4) is necessary.

---

### Chunk 3 — Add Trimming

Use `/gapless` metadata. Directory-level `encoderDelay` cache. Trim `AudioBuffer` before scheduling. Log `trimDelay`/`trimPadding` on each `track_scheduled` event.

**Test:** listen to same album. Acceptance criterion: imperceptible gap on continuous music. If gap gone → done (may skip Chunk 4). If residual gap → Chunk 4.

---

### Chunk 4 — Pre-Scheduled Overlap (if needed)

Pre-schedule next source node from the AudioContext timeline rather than waiting for `ended`. Only build if Chunk 3 measurement shows residual scheduling gap.

**Chunks 2 and 3 can be merged** if Chunk 1 confirms metadata is present — no need to test the un-trimmed state in isolation if the metadata story is clear. The split exists to capture diagnostic data, not because they can't coexist.

---

## Implementation Order

1. **Build `/gapless` endpoint.** Log the raw `music-metadata` output for a real file. Confirm metadata is present before any client work.

2. **Player B: switch to AudioBufferSourceNode (no trimming).** Fetch → decode → `source.start(endTimeOfPrev)`. Update seek, pause, progress, state save, media session, queue clear for Player B. This is the major coupling change.

3. **Test on device.** Listen to a continuous album on Player B. Assess whether the scheduling gap alone is eliminated.

4. **Add trimming.** Build directory-level delay cache. Read `encoderPadding`/`totalSamples` per track from the `/gapless` endpoint. Trim buffers before scheduling.

5. **Test on device.** Listen to the same album. Apply the acceptance criterion: is the gap imperceptible? If yes, done. If residual gap remains, proceed to Step 6.

6. **Add pre-scheduled overlap (Option C).** Compute `endTime` precisely, schedule next source node before `ended`. Verify under adverse conditions.

7. **Handle edge cases explicitly:** files without gapless metadata (no trim — gap at that boundary), rapid user skips (cancel in-flight fetches and decodes), queue clear while decoding (abort and null sources), tab backgrounded during decode (handle rejection from `decodeAudioData`).
