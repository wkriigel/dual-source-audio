---
description: Consolidate session learnings into DESIGN_GUIDELINES.md, memory files, and inline comments. Run at natural breakpoints or when the user asks to save progress.
---

# /document — Session Documentation Pass

Consolidate everything learned in this session into the right permanent homes. Run this at natural breakpoints or when the user asks. Do NOT create new files unless they clearly belong — update existing ones.

## What to do

### 1. DESIGN_GUIDELINES.md
- Add or update sections for any new interaction patterns, animation systems, or component behaviors introduced
- Be specific: include timing values, CSS properties, class names, and the reasoning
- Use the existing format: section header, brief rationale, then specifics
- Do not duplicate what's already there — check before writing

### 2. Memory files (local project memory directory)
- Save **project** memories for decisions, deferred work, or state changes
- Save **feedback** memories for any corrections or confirmed approaches the user validated
- Save **user** memories if you learned something new about the user's preferences or working style
- Update MEMORY.md index if you add or change files
- Do not save ephemeral task details or things derivable from the code

### 3. Inline code comments
- Only add a comment if the WHY is non-obvious: a workaround, an invariant, an async gotcha, a platform-specific behavior
- One line max — no docstrings, no block comments, no "this does X" descriptions
- Remove any placeholder or stale comments if you see them
- Prefer updating existing comments over adding new ones

### 4. What NOT to do
- Do not create README files, changelogs, or task lists
- Do not comment what the code obviously does
- Do not repeat yourself across files
- Do not over-document — less is more

## Process
1. Read the current DESIGN_GUIDELINES.md and relevant memory files first
2. Identify what's new or changed since last documented (use the conversation and your knowledge of the files)
3. Make targeted edits — one concern at a time
4. Report back: what was added/updated and where, in 3–5 bullet points
