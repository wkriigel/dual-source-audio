# UX Notes — Friction, Observations, and Feature Ideas

*Backlog and interface observations. Proposed features are not implemented unless marked done.*

## Current Friction (as of 2026-05-24)

### Queue / Browser Flow

✅ **Resolved 2026-05-25** — the two-stacked-modal flow was replaced by the dual-panel sheet (queue and browser side by side with focus switching, directional slide-in animations, shared footer). See `DESIGN_GUIDELINES.md` → Overlay Screens and `HISTORY.md` → Phase 6. Remaining polish items are tracked below under Overlay Visual Polish.

---

### Overlay Visual Polish (queue panel + browser)

Things that read as unfinished:

- **Title bar** in queue/add screens doesn't match the player's color or bevel style closely enough. It should feel continuous with the player chrome.
- **Item lists** (queue tracks, directory browser rows) go full-width when they should merge with the inset/tray feeling the background and border styling is already setting up. The rows are fighting the container.
- **Icon positioning** in list rows is off relative to the text.
- **List row colors and borders** don't feel right — needs refinement pass.
- **Bottom summary bar** is currently dark (mimicking the LCD display). It should be gray, and it should only show totals (total tracks, total duration) — not current position ("2 of 11"). That's a mixed-purpose bar; simplify it to just totals.

---

### Typography

- **"Dual Source Audio"** in the title bar: font size too large. Feels heavy relative to the rest of the header.
- **"Deck 1" / "Deck 2"** labels on the tape bay sides: too close to the top edge. Needs more breathing room.
- General note: typography is a known area to iterate by feel — design directly in the running app rather than spending time speccing in docs.

---

### Audio Library / Browse Sources

The `roots.json` multi-root architecture supports folders on multiple drives. Empty roots and folders still need clearer empty states.

---

## Empty States

Not designed yet. Needed in:
- **Player screen** when no audio is loaded to a deck (both decks could be empty on first use)
- **Queue panel** when a deck's queue is empty (partially handled but rough)
- **Browser** when a folder has no audio files

Empty states should use the same surfaces and typography as the populated panels.

---

## Feature Ideas

### Tape Reel Visuals
*Priority: High. Proposed.*

Replace the current rev/cue knob buttons (visually — the functions stay) with half-circle reel indicators on either side of the cover art in the tape bay. As playback progresses, the source reel (left) shrinks and the take-up reel (right) grows — exactly how a real cassette works.

**Increment 1:** Clean static visual — half circles that accurately represent playback position. Remove the current round knob SVGs from the side panels. Tapping either side fires the existing −30s / +30s function.

**Increment 2:** Animation — smooth, continuous movement during playback. The shrink/grow should feel like watching real tape.

**Increment 3:** Texture — the reel should look like wound tape, not just a circle. A texture or ring pattern that suggests physical media.

**Future / stretch:** Draggable tape to scrub position. Remove the grill progress bar entirely and let the reels be the only scrub interface. Ambitious, but the right end-state if it works.

---

### Browser / More Audio Sources
*Priority: Medium.*

Consider empty states and a clearer roots overview when multiple library locations are configured.

Potential future: external metadata and album art lookup (MusicBrainz or similar). Would improve the queue panel display for albums without embedded tags. Medium complexity, worth exploring.

---

### Overlay Transitions
✅ **Done** — directional slide animations shipped with the dual-panel sheet. See `DESIGN_GUIDELINES.md` → Sheet animation.

---

### Auto-Scrolling Track Title
✅ **Done** — implemented as a seamless ticker with play-once and tap-to-loop. See `DESIGN_GUIDELINES.md` → Track Strip / Marquee.

---

### Queue End Behavior — Loop B / Auto-Stop Both
*Priority: Medium. Two paired controls for how the players behave at queue boundaries.*

**Loop Deck B button**: toggle on Deck 2's control area; when active, queue wraps from last track back to track 0. Latch pattern (`.btn-pressed` while active). Engine already advances with `% flatTracksB.length` — the button just needs to expose this as a user-controlled flag.

**Auto-stop button**: when Deck A's queue ends, stop both decks (Deck B included). Currently hardcoded on — make it a toggleable button. Natural use case: set an audiobook queue, set music, let both play, have everything stop when the book ends.

**Pre-buffering interactions (note for implementation):**
- Loop B ON: when pre-buffering and on the last B track, load track 0 as the preload target (not nothing)
- Loop B OFF: when on the last B track, don't preload — queue ends there
- Auto-stop ON: when A is on its last track, skip pre-buffering for A (nothing follows); B is unaffected and continues pre-buffering normally
- Auto-stop OFF: A ends independently; B keeps playing and pre-buffering as usual

---

### Button Click Sounds
*Priority: Low.*

Subtle click/mechanical sound on button press. Would reinforce the physical feel. Should be nearly imperceptible — felt more than heard. Probably a very short, quiet sample or synthesized click via Web Audio.

---

### Queue: Remove Individual Track
*Priority: Medium. Currently Clear Queue is all-or-nothing.*

Add a swipe-to-remove or long-press gesture on queue items. A simple approach: swipe left reveals a delete button. Each item should be individually dismissible. This completes the add-single-file workflow — if you add the wrong track, you can remove it without clearing the whole queue.

---

### Queue: Drag to Reorder
*Priority: Low–Medium. Depends on Remove Individual being done first.*

Standard drag handle (⋮⋮) on queue items to reorder. Need to track `flatTracks` index correctly post-reorder and update `trackIdxA/B` to point to the same track after the move. The album/section header grouping adds complexity — dragging across section boundaries means moving a file out of its album block, which would require splitting or merging queue items.

---

### Audio Effects (Tape Hiss / Saturation)
*Priority: Low. Interesting experiment, not urgent.*

Always-on subtle tape processing via Web Audio API. Feature-flagged so it can be disabled if it gets annoying. Main value is the novelty and the technical learning — no mainstream player app does this. Build only after higher-priority items are done.
