# Dual Source Audio

<img src="assets/screenshots/dcd-v6.jpg" alt="Dual Source Audio's two cassette-style decks and mix controls" width="440">

A self-hosted audio player with two queues playing at once. Built for listening to audiobooks with ambient music underneath, with a local audio library accessible through Tailscale.

## Under the hood

- Both decks share a Web Audio engine and an equal-power mix knob.
- Short tracks join in one continuous buffer, with encoder silence trimmed. Tracks over ten minutes stream instead to limit memory use on iOS.
- Named library roots point to folders on disk. Queues and playback positions live in a JSON file.
- The Technics M202 inspired the controls: latching buttons, rotary knobs, and RMS meters.
- Queue and folder panels overlap in one sheet. Tap the exposed edge to switch focus.

## Stack

JavaScript, HTML/CSS, Node.js, Express, Web Audio API, music-metadata, dotenv. Tailscale, Eruda, Figma/Figma Make, Claude Code.

## Getting started

Requires Node.js 18+ and npm, plus your own audio files. iOS Safari is the main playback target. Remote access uses Tailscale on both devices; the server has no application authentication. Keep it on a trusted private network.

From the repository folder, in PowerShell:

```powershell
npm ci
Copy-Item roots.json.example roots.json
Copy-Item .env.example .env
```

Edit `roots.json` to point at your audio folders, then run:

```powershell
node server.js
```

Open **[localhost:8080](http://localhost:8080)**. No build step.

More notes: [setup and API](docs/MAINTENANCE.md), [gapless playback](docs/GAPLESS_PLAYBACK.md), [controls](docs/PLAYER_CONVENTIONS.md), [design](docs/DESIGN_GUIDELINES.md), and [development history](docs/HISTORY.md).
