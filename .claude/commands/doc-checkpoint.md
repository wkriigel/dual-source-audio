---
description: End-of-session comprehensive doc review — updates CLAUDE_CONTEXT.md, HISTORY.md, MAINTENANCE.md, and checks for archive candidates. Run after /document at the end of each session.
---

End-of-session comprehensive doc review. Run `/document` first (or alongside) to handle memory files and `DESIGN_GUIDELINES.md` inline updates — this skill covers the bigger-picture docs: `CLAUDE_CONTEXT.md`, `HISTORY.md`, `MAINTENANCE.md`, and the archive protocol. Work through each step below in order.

---

## Step 1 — Summarize the session

In one paragraph, describe what was done: what features were added, what was changed, what was tried and reverted, what bugs were fixed. Be specific about file names and function names. This summary drives the rest of the checkpoint.

---

## Step 2 — Update `docs/CLAUDE_CONTEXT.md`

Read the file and check each section:

- **Open Items table** — Did any open item get completed? Remove it. Did a new significant open item emerge? Add it with an effort estimate and notes.
- **iOS Constraints** — Was any new iOS-specific behavior discovered? Add it with the workaround.
- **UI Patterns** — Was a new interactive pattern established that future sessions should repeat? Add it.
- **Working Method** — Did anything happen this session that should update how future sessions approach work?

Only update sections where something actually changed. Don't rewrite for style.

---

## Step 3 — Update `docs/DESIGN_GUIDELINES.md`

Read the file and check:

- Was a new UI component built? Add its spec (colors, sizing, animation timing, construction).
- Was a design decision made that overrides or refines something in the guidelines? Correct it.
- Was a known limitation discovered about a design element? Document it.

---

## Step 4 — Update `docs/HISTORY.md`

If this session represented a meaningful phase of work — a new feature system, a redesign, a cleanup pass, or an instructive failure — add a new section at the bottom:

```
## Phase N — Name (YYYY-MM-DD)

What changed, why, what was tried and failed if anything, what was learned.
```

If the session was minor (small bug fix, one-line change), skip this step.

---

## Step 5 — Check for archival candidates

Look at the files in `docs/` (not `docs/archive/`). Ask:

- Is there a doc that describes a plan for something now fully built?
- Is there a doc whose content is now fully captured in `CLAUDE_CONTEXT.md` or `DESIGN_GUIDELINES.md`?
- Is there a doc more than a few months old that no longer reflects current reality?

If yes, follow the archive protocol in `docs/DOC_GUIDE.md`.

---

## Step 6 — Update `docs/MAINTENANCE.md` if needed

If the file structure changed, a new endpoint was added, a dependency version changed, or the startup procedure changed — update the relevant section.

---

## Done

Confirm which docs were updated and which were left unchanged. If a step was skipped, say why.
