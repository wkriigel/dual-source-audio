---
description: Review how a skill performed in this session and propose targeted improvements to the skill file. Run after using a skill that felt rough, incomplete, or could have been more efficient.
---

# /refine-skill — Self-Improvement Loop

Improve a skill file based on how it actually performed in this conversation.

## Usage

Run as: `/refine-skill <skill-name>`  
Example: `/refine-skill suggest` or `/refine-skill doc-checkpoint`

If no skill name is given, ask the user which skill to refine.

## Process

### 1. Read the skill file
Read `.claude/commands/<skill-name>.md` in full.

### 2. Review this session's usage
Look back at this conversation for evidence of:
- Steps that were unclear, skipped, or interpreted inconsistently
- Token-heavy reasoning that could be replaced by a deterministic script
- Output that was too long, too short, or mis-formatted for the user's needs
- Anything the user had to correct or redirect after the skill ran
- Steps that never applied and add noise

### 3. Propose a diff
Write out the specific change(s) you'd make — not a full rewrite unless warranted. For each change:
- Quote the current text
- Show the proposed replacement
- One sentence on why

### 4. Ask before applying
Summarize the proposed changes and ask the user to confirm before writing to the file. If they approve, apply each change using Edit.

### 5. If a deterministic script would help
Check whether `.claude/scripts/` already has one that applies. If not, propose what script would be worth building — name it, describe its inputs/outputs. Don't build it without asking.

## Quality bar
- Do not rewrite a skill just to make it "cleaner" — only change what session evidence supports
- One or two focused changes beat a wholesale overhaul
- If the skill worked well, say so and skip
