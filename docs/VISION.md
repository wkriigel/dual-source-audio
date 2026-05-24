# Dual Source Audio: Project Direction

## Purpose

Play two independent audio queues at once, with a shared mix control and saved positions. Audiobooks with background music are the original use case. Either deck can hold any supported audio.

The app serves a local library through Node.js. Tailscale provides private remote access. The frontend is vanilla HTML/CSS/JavaScript with no build step.

## Visual Reference

The Technics M202 dual cassette deck informed the layout: two tape bays, a center control section, mechanical buttons, and a display. Bevels, inset surfaces, button travel, and rotary controls carry that reference into the interface.

See `DESIGN_GUIDELINES.md` for component details and animation timings.

## Scope

- Single-user, self-hosted playback. There is no application authentication; access depends on the host's network configuration.
- iOS Safari is the primary target, with Add to Home Screen support.
- A browser app, without a native wrapper or App Store distribution.
- Local files, named library roots, and flat JSON state.

## Priorities

These are development ideas, not completed features:

1. Tape reel indicators that represent playback position.
2. Queue/browser polish, typography, and empty states.
3. Queue editing and queue-end controls.
4. Optional audio effects and metadata lookup.

Current implementation details and outstanding checks live in `CLAUDE_CONTEXT.md`; the backlog is in `UX_NOTES.md`.
