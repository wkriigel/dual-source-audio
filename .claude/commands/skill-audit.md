---
description: Audit all skills for description frontmatter, deterministic script opportunities, and composability. Run periodically or after adding several new skills.
---

# /skill-audit — Skill Health Check

Audit every skill in `.claude/commands/` against three criteria.

## Process

### 1. Inventory
Glob `.claude/commands/*.md` and list every skill found.

### 2. For each skill, check three things

**A — Description frontmatter**  
Does the file start with `---` and have a `description:` field?  
The description is what Claude reads to decide whether to invoke the skill automatically.  
Flag: MISSING / PRESENT

**B — Deterministic opportunities**  
Read the skill instructions. Are there steps where Claude reasons about something that could instead be answered by running a script?  
Examples: "check if the server is running", "list recently modified files", "count open items in a table"  
Flag: NONE FOUND / OPPORTUNITY: [describe what script would do]

**C — Composability**  
Does this skill duplicate steps from another skill?  
Does this skill do two distinct things that should be separate skills?  
Flag: OK / OVERLAP WITH [other skill] / SHOULD SPLIT: [describe]

### 3. Output format

For each skill, one row:

```
skill-name
  A. Description: PRESENT ✓ / MISSING ✗
  B. Scripts:     NONE FOUND / OPPORTUNITY: [description]
  C. Composability: OK / [issue]
```

### 4. Punch list

After the table, list the top 3 actions worth taking, in priority order. Be specific — name the file, name the change.

### 5. Ask before doing anything

This skill only reads and reports. Do not edit any files. After presenting the audit, ask the user which items to act on.
