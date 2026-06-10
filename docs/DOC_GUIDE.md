# Documentation Guide

How this project's docs work, what each file is for, when to update them, and when to archive.

---

## The Active Docs

These are living references. Keep them current. A future Claude session reads these first.

Beyond the three below, four more living docs exist and follow the same keep-current rule:
- **`docs/VISION.md`** — purpose, aesthetic direction, priority framework. Update only when goals or priorities genuinely shift.
- **`docs/UX_NOTES.md`** — friction observations and feature ideas, primarily user-written. Mark items ✅ done when shipped; don't curate the user's notes.
- **`docs/PLAYER_CONVENTIONS.md`** — transport control semantics. Update when a control's behavior is added or changed.
- **`docs/GAPLESS_PLAYBACK.md`** — gapless engine reference. Update when the engine architecture or its invariants change.

### `docs/CLAUDE_CONTEXT.md`
**What it is:** The primary Claude-powering doc. Everything a new session needs to understand the app, its constraints, its patterns, and its open items.

**Update when:**
- A new iOS constraint is discovered
- A new architectural pattern is established
- An open item is completed (remove it from the table)
- A new significant open item is identified
- The working method changes

**Do not put in here:** implementation details that belong in code comments, historical context that belongs in `HISTORY.md`, or design specifics that belong in `DESIGN_GUIDELINES.md`.

---

### `docs/DESIGN_GUIDELINES.md`
**What it is:** The UI design system reference. Colors, typography, component specs, animation timing, the button state machine.

**Update when:**
- A new UI component is added (document its spec)
- A visual decision is made that future sessions should repeat (document the rule and why)
- A spec turns out to be wrong or was changed during implementation (correct it)
- A known limitation or workaround affects a design element (document it)

**Do not put in here:** JS implementation details, server behavior, operational how-to.

---

### `docs/MAINTENANCE.md`
**What it is:** Operational reference. How to run the server, configure roots, add audio, restart, pm2, API endpoints.

**Update when:**
- A new server endpoint is added
- The startup procedure changes
- Dependencies change (especially version pins like `music-metadata@7`)
- The file structure changes

---

## The History Doc

### `docs/HISTORY.md`
**What it is:** Narrative account of how the app evolved — not a changelog, a story with context. Explains why things are the way they are, what was tried and failed, and the lessons that shaped the working method.

**Update when:** A phase of significant work completes — a new feature system, a major redesign, a codebase cleanup, or any session where something was tried and failed in an instructive way.

**Format:** Add a new `## Phase N — Name` section at the bottom. Write in past tense. Include: what changed, why, what failed if anything, and what was learned. Link to `CLAUDE_CONTEXT.md` or `DESIGN_GUIDELINES.md` if the findings live there.

**Do not update mid-session.** Write the history entry after the work is done and tested.

---

## Archive Protocol

### When to archive a doc

Archive a doc when:
- It was written for a specific phase of work that is now complete and whose decisions are captured elsewhere
- Its content is superseded by a newer doc (for example, an old brief superseded by CLAUDE_CONTEXT)
- It describes a plan for something that was built — the code is now the spec, not the plan
- It is more than a few months old and no longer reflects current reality

Do **not** archive:
- `CLAUDE_CONTEXT.md`, `DESIGN_GUIDELINES.md`, `MAINTENANCE.md` — these are living references
- `HISTORY.md` — it grows, it doesn't get archived

### How to archive

1. Move the file to `docs/archive/`
2. Rename it with a date suffix: `FILENAME_YYYY-MM.md`
3. Update `MAINTENANCE.md`'s file structure section if it listed the archived file
4. Update `CLAUDE_CONTEXT.md` if it referenced the archived file

### Archive naming convention

`ORIGINAL_NAME_YYYY-MM.md` — year and month of archival, not creation.

---

## Skills

Two complementary slash commands handle doc maintenance:

**`/document`** — lightweight, run at natural breakpoints within a session. Updates `DESIGN_GUIDELINES.md` with new patterns and writes to memory files. Takes 2–3 minutes. Use it whenever a meaningful UI decision or working-method correction happens.

**`/doc-checkpoint`** — comprehensive, run at end of session. Reviews `CLAUDE_CONTEXT.md` (open items, iOS constraints, patterns), adds a `HISTORY.md` entry if warranted, checks for archival candidates, and updates `MAINTENANCE.md` if the structure or API changed. Explicitly does not duplicate `/document`'s memory and design-guidelines work.

**Typical flow:** run `/document` during the session when notable things happen, run `/doc-checkpoint` before closing the session.

---

## What Does NOT Need Documenting

- Code patterns and conventions already visible in the codebase
- Git history (use `git log` when needed)
- Debugging sessions that didn't produce lasting decisions
- Ephemeral task details (in-progress work, current session state)
- Implementation details that belong in code comments rather than docs
