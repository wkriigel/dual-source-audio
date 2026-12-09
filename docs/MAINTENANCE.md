# Dual Source Audio — Maintenance Guide

How to run, configure, and maintain Dual Source Audio on Windows 11.

---

## Starting the Server

Open a terminal in the repository folder and run:

```
node server.js
```

The server runs on port 8080. Access it locally at `http://localhost:8080` or from your iPhone via Tailscale at `http://audio-host.<tailnet>.ts.net:8080`.

To stop it: `Ctrl+C` in the terminal.

**Restart after code changes (PowerShell, no pm2):**

```powershell
Get-Process node -ErrorAction SilentlyContinue | Stop-Process -Force; node server.js
```

**Important:** Any change to `server.js` requires a full restart — the running process will not pick up changes automatically. Frontend changes (`app.js`, `style.css`, `index.html`) take effect on hard-refresh without a server restart.

The server caches metadata and gapless data in memory and persists them to `cache.json`, which is reloaded on restart — so restarts don't lose tag/duration caches. Album art is cached in memory only. Delete `cache.json` to force re-parsing (e.g., after retagging files).

---

## Running Permanently (pm2)

For always-on access without keeping a terminal window open:

```
npm install -g pm2
pm2 start server.js --name dual-source-audio
pm2 save
pm2 startup
```

`pm2 startup` generates a command to run — copy and run it to make the server survive reboots.

**pm2 commands:**
```
pm2 status              # check if running
pm2 logs dual-source-audio     # view server output
pm2 restart dual-source-audio  # restart after code changes
pm2 stop dual-source-audio     # stop
```

---

## Fresh Install — Audio Directory

The `audio/` directory is not included in the repository (it contains personal media files). A working install needs at least one folder of audio files for the app to be useful.

**Expected structure:**
```
audio/
  Book Title by Author/
    01 - Chapter One.mp3
    02 - Chapter Two.mp3
  Artist - Album Name/
    01 - Track.m4a
    02 - Track.m4a
  Another Album/
    cover.jpg        ← optional, used as album art fallback
    01 - Track.mp3
```

Each subfolder becomes a browsable item in the app. Files within a folder are sorted alphabetically — prefix track numbers to ensure correct order. Supported formats: `.mp3`, `.m4a`, `.m4b`, `.aac`, `.wav`, `.flac`.

Point `roots.json` at this directory (or any number of directories) — see below.

---

## Adding Audio to the Library

The app reads from `roots.json`. Currently:

```json
[
  { "name": "My Library", "path": "C:\\path\\to\\audio" }
]
```

**To add a new drive or folder:**

1. Open `roots.json`
2. Add an entry:
   ```json
   [
     { "name": "My Library", "path": "C:\\path\\to\\audio" },
     { "name": "D Drive Music", "path": "D:\\Music" },
     { "name": "Audiobooks", "path": "E:\\Audiobooks" }
   ]
   ```
3. Restart the server (`pm2 restart dual-source-audio` or `Ctrl+C` and `node server.js`)
4. The new root appears in the app's Browse panel immediately

**No other changes needed.** The app browses whatever folder structure exists — no fixed naming convention required, though alphabetical file naming ensures correct track order.

---

## File Formats

Supported: `.mp3`, `.m4a`, `.m4b`, `.aac`, `.wav`, `.flac`

iOS Safari handles all of these natively. Files are served with correct MIME types:
- `.mp3` → `audio/mpeg`
- `.m4a`, `.m4b` → `audio/mp4`
- `.aac` → `audio/aac`
- `.wav` → `audio/wav`
- `.flac` → `audio/flac`

No transcoding is done server-side. Files must be in a format iOS can play.

---

## State and Position Saving

Player positions are saved to `state.json` in the project root. This file is auto-created and auto-updated — do not edit it manually while the app is open.

```json
{
  "mixBalance": 0,
  "playerA": {
    "queue": [{ "root": "My Library", "folder": "Book Title" }],
    "trackIndex": 2,
    "position": 847.3
  },
  "playerB": {
    "queue": [{ "root": "My Library", "folder": "Album Title" }],
    "trackIndex": 0,
    "position": 12.4
  }
}
```

To reset player state: delete `state.json`. On next load, both players start empty.

State is saved:
- Immediately on pause or track change
- On page close (`beforeunload`)
- Every 5 seconds during active playback (debounced)

---

## Tailscale

Use your server's MagicDNS hostname, for example `audio-host.<tailnet>.ts.net`. Replace `<tailnet>` with your own tailnet DNS name.

Tailscale must be running on both devices. Check the system tray icon on Windows. If the iPhone can't reach the server, check:
1. Tailscale is connected on both devices (green dot in Tailscale app)
2. The server is actually running (`pm2 status` or check the terminal)
3. Windows Firewall isn't blocking port 8080 (add an inbound TCP rule if needed)

---

## Windows-Specific Notes

**Sleep prevention:** If the Windows machine goes to sleep, the server stops. To keep the server always accessible:
- Open Power Settings → System → Power & Sleep
- Set "When plugged in, PC goes to sleep after" → Never (or a long timeout)

**Firewall:** If the server was reachable in Rung 2 testing, the firewall is already allowing port 8080. If it stops working after a Windows update, re-add the inbound rule: Windows Defender Firewall → Advanced Settings → Inbound Rules → New Rule → Port → TCP 8080.

**File sync:** If the repository is in a synced folder, exclude `node_modules/`. Local config, media, state, caches, and logs are ignored by Git; that does not exclude them from a separate file-sync service.

---

## Project File Structure

```
audioshelf/
  server.js              Express server — all API endpoints
  roots.json             Audio library roots config
  .env                   PORT=8080
  state.json             Auto-written player state (do not edit while app is open)
  cache.json             Auto-written metadata/gapless cache (safe to delete, gitignored)
  package.json           Node dependencies (express, dotenv, music-metadata)
  node_modules/          Installed packages (do not sync or commit)
  CLAUDE.md              Entry point for Claude sessions
  public/
    index.html           App shell + SVG knob definitions
    app.js               All frontend logic (vanilla JS)
    style.css            All styles
    manifest.json        PWA manifest (Add to Home Screen config)
  audio/                 Audio library (browsed via roots.json, gitignored)
  logs/                  Runtime diagnostic logs (gapless-debug.jsonl, gitignored)
  assets/
    technics.jpg         Design reference — Technics M202 cassette deck
    figma.png            Figma design screenshot
    dcd-v1.png … v6.jpg  Design iteration screenshots
  docs/
    CLAUDE_CONTEXT.md      Architecture, iOS constraints, patterns, open items
    VISION.md              Purpose, aesthetic direction, priority framework
    UX_NOTES.md            Current friction and feature ideas
    PLAYER_CONVENTIONS.md  Transport control semantics
    GAPLESS_PLAYBACK.md    Gapless engine reference
    DESIGN_GUIDELINES.md   Living UI design reference (keep current)
    MAINTENANCE.md         This file
    HISTORY.md             How the app evolved and why
    DOC_GUIDE.md           Doc maintenance protocol
    archive/               Historical documents (date-suffixed)
```

---

## API Reference (for future development)

| Endpoint | Purpose |
|---|---|
| `GET /roots` | List root names from roots.json |
| `GET /browse?root=X&path=Y` | One level of folder/file listing |
| `GET /files?root=X&path=Y` | All audio files under path, recursively |
| `GET /audio?root=X&path=Y` | Stream audio file (range request supported) |
| `GET /metadata?root=X&path=Y` | ID3/MP4 tags: title, artist, album, trackNo, duration. Cached in memory. |
| `GET /albumart?root=X&path=Y` | Embedded cover art → falls back to cover.jpg/folder.jpg. Cached in memory. |
| `GET /gapless?root=X&path=Y` | Encoder delay/padding, total samples, duration — used for gapless trimming and the >10 min stream-mode check |
| `POST /log` | Append client diagnostic event to `logs/gapless-debug.jsonl` |
| `GET /state` | Current player state |
| `POST /state` | Save player state |
| `GET /` | Serve index.html |

All paths are relative to the named root's absolute path on disk. The client never sees actual disk paths. All audio/metadata/albumart endpoints validate the resolved path stays within the named root (path traversal protection).

---

## Making Code Changes

1. Edit files in the project directory
2. For server changes: restart with `Get-Process node -ErrorAction SilentlyContinue | Stop-Process -Force; node server.js` (PowerShell)
3. For frontend changes: hard-refresh the browser (`Cmd+Shift+R` on iOS Safari, or close and reopen the PWA)
4. Test locally at `http://localhost:8080` before testing on iPhone

**Dependencies:** `express`, `dotenv`, `music-metadata@7` (last CommonJS version — do not upgrade to v8+, it switched to ESM and will break the server).

New Claude sessions bootstrap automatically from `CLAUDE.md` in the project root, which points to the docs reading order (`docs/CLAUDE_CONTEXT.md` first).
