# Player Conventions

*What we're building and what every control means. Read before adding or changing any transport control behavior.*

---

## What We're Building

A dual-deck web player with a mixer. The core idea: two independent queues playing simultaneously, with a crossfader between them. Think of a DJ mixer crossed with a cassette deck — two sources, one output, continuously mixed.

The **content** on each deck is user-defined and should not be assumed by the system. Either deck can hold music, audiobooks, ambient sound, podcasts, or anything else. The system treats content as audio — duration and file type, nothing more. Don't hardcode "Player A = audiobooks, Player B = music" into any logic or UI.

**Reference points for design decisions (apply all, then choose):**

| Reference | Teaches us |
|---|---|
| foobar2000 | Gapless playback, encoder silence handling, transport precision |
| Spotify | Modern streaming conventions, queue model, media session behavior |
| Audible | Long-form content handling, position persistence, resume accuracy |
| Dual cassette deck (Technics M202) | Physical transport metaphors, deck independence |
| DJ mixer | Two-source simultaneous play, crossfader, cue/monitor conventions |
| iOS Safari constraints | What the platform actually supports — the override for everything above |

Physical reference: `assets/technics.jpg`.

---

## Playback Model Controls

The following are model-level controls. Some are not yet exposed in the UI — when they are, they follow these definitions:

| Control | Default | Description |
|---|---|---|
| Auto-loop B | On | Player B loops back to the first track when the queue ends |
| A ends both | Off | When Player A reaches end of queue, both players stop |

These are per-session configuration, not per-deck hardware. The underlying behavior (B loops, A doesn't) is the default until exposed as user controls.

---

## The Two Decks

Two decks, symmetric controls, different defaults. The player is content-agnostic — the "deck 1 = audiobooks" framing is a usage suggestion, not a system constraint.

**Implementation (internal only):**
Both decks run the same unified engine: `AudioBufferSourceNode` — Web Audio API, decoded into memory — enabling gapless track transitions. Both fall back to `<audio>` streaming for files >10 min that would OOM on iOS during decode. See `GAPLESS_PLAYBACK.md`.

The streaming fallback is an implementation detail, not a user-facing distinction; it stays until a memory-safe gapless strategy for long files is found.

---

## The Crossfader

A rotary knob between the two decks. Center = equal mix. Left = Deck 1 only. Right = Deck 2 only.

Equal-power law: `gain1 = cos(t × π/2)`, `gain2 = sin(t × π/2)` where `t = (balance + 1) / 2`. This preserves perceived loudness across the range. Drag up = increase balance toward right, drag down = toward left.

---

## Transport Controls (Both Decks, Identical Conventions)

### Play ▶
Starts playback from current position. Latches (button stays highlighted while playing).
- If playing: no-op.
- If paused or idle: resumes from paused position.
- If no buffer loaded yet (cold restore): loads and starts.

### Pause ⏸ — Play/Pause Toggle
**Pause is a play/pause toggle.** This is the standard modern convention.
- If playing: pauses. Button latches.
- If paused (button latched): resumes. Equivalent to pressing Play.
- If idle (neither latched): resumes from last known position, same as Play.

The distinction between Play and Pause buttons is visual state only — both resume playback when the deck is stopped. Pause additionally pauses when playing.

### Stop ⏹
Freezes playback at current position, moves both Play and Pause to idle (unhighlighted). Position is not lost — pressing Play resumes from here. The deck is "parked."

**Stop ≠ Pause.** Stop clears the button latch. Pause holds it.

### Prev ⏮
Goes to the previous track in the queue.
- If on track > 0: go to previous track. Play state carries over (playing → plays previous; paused → loads previous at start).
- If on track 0: no-op. There is no previous track.

**Prev does not seek to 0:00 of the current track.** That is what Rev (−30s) or the seek bar is for.

### Next ⏭
Advances to the next track. On Deck 2: wraps to track 0 if Auto-loop B is on. On Deck 1: stops at queue end.

Either deck: if the next track is already preloaded, transition is gapless. Otherwise a brief gap is acceptable.

### Rev ◀◀ — Rewind 30 seconds
Skips back 30 seconds. Clamps to 0:00. Does not change play/pause state.

### Cue ▶▶ — Fast forward 30 seconds
Skips forward 30 seconds. Clamps to track end. Does not change play/pause state.

---

## Seek Bar

Drag to any position. Does not change play/pause state — playing continues from new position; paused updates position but stays paused.

---

## Button State Machine

Three states per deck:

```
playing → Play latched, Pause clear
paused  → Pause latched, Play clear
idle    → Both clear (stop pressed, queue cleared, or fresh start)
```

`setPlayerButtons(player, 'playing' | 'paused' | 'idle')` manages this.

Stop always lands in `idle`. This is the visual distinction from pause — stop unlatches everything.

---

## Gapless Playback

Gapless is required for continuous audio split across tracks (live albums, long works). Current reality:
- Both decks: gapless via the overlap-add concat buffer engine. Works for tracks ≤10 min.
- Boundaries to/from a stream-mode track (>10 min) have a brief gap. Acceptable for now.

See `GAPLESS_PLAYBACK.md` for implementation details and troubleshooting.

---

## Queue Model (Both Decks Symmetric)

```
queue[]       — [{ root, folder, files[], name }]  — array of loaded items
flatTracks[]  — [{ queueIdx, root, file }]         — all files across all items, in order
trackIdx      — current position in flatTracks
```

The queue is additive. Albums/items are added, not reordered or deleted within a session (outside of "Clear"). Tapping a track in the queue panel jumps to it.

---

## Album Art

Sources in order: embedded ID3v2 cover → `cover.jpg` / `folder.jpg` in track directory → placeholder.

---

## What This App Is Not

- Not a library browser. Not a recommendation engine. Not social.
- Not a native iOS app. Safari PWA only.
- Not a single-deck player that happens to have two instances. The two decks exist simultaneously and are mixed — that is the core feature.
