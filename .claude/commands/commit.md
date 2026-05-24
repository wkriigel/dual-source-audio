---
description: Stage and commit current changes with a well-formed message. Runs git-commit-prep.ps1 to gather context, then drafts and executes the commit.
---

## Step 1 — Gather context

Run the prep script to see what changed:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .claude/scripts/git-commit-prep.ps1
```

Also run `git diff --staged` (full diff, not just stat) if the staged changes are non-trivial and the summary alone isn't enough to write a good message.

## Step 2 — Identify the area

Use one prefix that best describes what changed:

| Prefix | Files |
|---|---|
| `frontend:` | `public/app.js`, `public/index.html`, `public/style.css`, `public/manifest.json` |
| `server:` | `server.js` |
| `docs:` | `docs/`, `README.md`, `CLAUDE.md` |
| `config:` | `package.json`, `.gitignore`, `.gitattributes`, `.env.example`, `roots.json.example` |
| `claude:` | `.claude/` — commands, scripts, settings |

If the change spans multiple areas, use the dominant one or list two separated by a comma (e.g. `server, docs:`).

## Step 3 — Write the message

Format: `area: imperative summary`

Rules:
- Imperative mood — "add", "fix", "update", "remove" — not "added" or "adding"
- Say what changed and why, not just that it changed ("fix seek on iOS" not "update audio handling")
- 72 characters max on the first line
- If the why needs more than a line, add a blank line then a short body paragraph
- No trailing period

Good examples:
```
frontend: fix crossfade knob animation on iOS Safari
server: add range request support for .m4b files
docs: add audio directory setup instructions to README
config: rename project to dual-source-audio in package files
claude: add commit skill and fix execution policy on on-edit hook
```

## Step 4 — Stage and commit

Stage any unstaged files that belong in this commit, then commit:

```powershell
git add <specific files>
git commit -m "area: summary"
```

Do not use `git add .` — stage files by name so nothing unexpected gets included.

After committing, run `git status` to confirm the working tree is clean.
