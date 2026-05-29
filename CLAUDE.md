# Dual Source Audio

A self-hosted Safari PWA that plays two audio queues simultaneously, running on a Win11 Node.js server accessed via Tailscale. Vanilla HTML/CSS/JS, no framework, no build step.

## Before doing anything

Read these docs in order — they are current and maintained:

1. `docs/CLAUDE_CONTEXT.md` — architecture, iOS constraints, patterns, open items
2. `docs/VISION.md` — purpose, aesthetic direction, priority framework
3. `docs/UX_NOTES.md` — current friction and feature ideas

For UI/design decisions: `docs/DESIGN_GUIDELINES.md`
For player/transport control conventions: `docs/PLAYER_CONVENTIONS.md`
For gapless playback architecture and troubleshooting: `docs/GAPLESS_PLAYBACK.md`
For operational details: `docs/MAINTENANCE.md`

## Working method

One change at a time. Test on device before the next change. See `docs/CLAUDE_CONTEXT.md` → Working Method.

## End of session

Run `/document` for memory and design guidelines updates. Run `/doc-checkpoint` for open items, history, and archive review.
