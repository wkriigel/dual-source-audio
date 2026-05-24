# Dual Source Audio

A self-hosted webapp for playing two audio streams simultaneously — an audiobook on one deck, ambient music on the other. Runs on a Windows home server, accessed from an iPhone over Tailscale as a PWA.

![Dual Source Audio interface](assets/dcd-v6.jpg)

---

## The Idea

Two independent audio queues, for audiobooks with background music. The library is local, and Tailscale provides private remote access.

---

## Design Direction

The UI is modeled on a Technics M202 dual cassette deck, reinterpreted rather than replicated. The visual language is early 2000s bevel and texture meets modern flat design — tactile, toy-ish, and physical. Buttons have mechanical weight. Knobs spring back. The RMS meters move like real VU meters.

The design process: Figma at high fidelity → semantic element labeling → Figma Make for initial code output → refined in the running app. The goal was a handoff workflow that didn't require a build pipeline or framework dependency.

---

## Technical Approach

**Stack:** Node.js + Express server, vanilla HTML/CSS/JS frontend. No framework, no build step, no CDN dependencies. Every line is readable without tooling.

**Audio:** Single Web Audio API `AudioContext` with both `<audio>` elements routed through independent `GainNode`s. Equal-power crossfade mix knob. Per-deck RMS meters with peak hold, driven by `AnalyserNode` on a `requestAnimationFrame` loop.

**iOS constraints:** iOS Safari interrupts the `AudioContext` on screen lock, auto-resumes audio on unlock regardless of JS, and leaves CSS `:active` stuck after first touch. All three required non-obvious workarounds discovered through testing — none are documented in MDN.

**Networking:** Tailscale MagicDNS. The server never exposes disk paths — only named roots from a config file. Range-request streaming for iOS seek support.

**State:** Flat JSON file. Queue, track index, and position persist across sessions for both decks.

---

## Structure

```
server.js       Express server — endpoints, streaming, metadata, state
roots.json      Audio library config — named roots pointing to any path on disk
public/
  index.html    App shell + all SVG knob definitions
  app.js        All client logic — vanilla JS
  style.css     All styles — CSS custom properties, no preprocessor
docs/           Design guidelines, architecture context, project history
assets/         Design reference images and iteration screenshots
```

---

## Build Process

The project was de-risked through a deliberate test sequence before any app code was written:

1. **iOS dual audio** — validated that Safari can play two streams simultaneously and documented the platform quirks
2. **Tailscale** — confirmed LAN + LTE access via MagicDNS
3. **Server** — built and tested all endpoints over Tailscale on mobile data
4. **App** — built the full frontend against the working server

Each rung was tested on the actual device before the next was started. The development notes from each phase are in `docs/archive/`.

---

## Setup

```
npm install
cp roots.json.example roots.json   # then edit the path to your audio library
cp .env.example .env
node server.js
```

The `audio/` directory is not included in the repo — it's personal media. Add your own audio files in subdirectories: each subfolder becomes a browsable item in the app. Point `roots.json` at any folder on disk (or multiple folders). See `docs/MAINTENANCE.md` for the expected directory structure.

---

## Development Environment

Windows 11 · VS Code · PowerShell · Node.js · Claude Code
