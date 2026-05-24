---
description: Generate grounded v2 feature suggestions ranked by VISION.md priorities. Run when the user asks what to work on next or wants a direction recommendation.
---

Generate grounded v2 suggestions for what to work on next. Follow this process exactly.

## Step 1 — Load context

Read these three files before generating anything:
- `docs/VISION.md` — purpose, aesthetic direction, priority framework
- `docs/UX_NOTES.md` — current friction and feature ideas with context
- `docs/CLAUDE_CONTEXT.md` — open items table

Do not generate suggestions from memory alone. The docs are the source of truth.

## Step 2 — Generate suggestions

Propose 3–5 specific things to work on. For each:

**[Name]**
- **What it is:** One sentence, concrete and specific — not "improve the UI" but "add directional slide transitions to the queue panel open/close."
- **Why it fits:** How it serves the vision (playback behavior, interface polish, technical experiments). Reference the priority framework from VISION.md explicitly.
- **Approach:** The actual implementation direction in 2–4 sentences. Enough that the user can evaluate whether the approach sounds right before committing.
- **Unknowns / risks:** What's uncertain. If there's an iOS constraint, a design decision that needs resolving first, or a dependency on another item — say so.

## Step 3 — Rank and recommend

After the list, state which one you'd start with and why in 2–3 sentences. Be direct — "I'd start with X because Y" not "any of these could be a good choice."

## Step 4 — Invite response

Ask the user to: pick one to go deeper on, reject suggestions and say what direction feels more right, or add constraints you missed.

---

## Notes on quality

- Suggestions should be specific enough to act on, not directions to explore.
- Every suggestion should have a clear connection to VISION.md's priority framework — if you can't articulate the connection, cut the suggestion.
- Don't pad the list. Three sharp suggestions beat five vague ones.
- If the tape reel feature is not yet built, it should appear on the list — it is a documented interface priority.
