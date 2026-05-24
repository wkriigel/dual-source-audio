# Rung 3 — Server Setup and Real File Streaming

## What This Tests

1. Can Node.js serve your actual audio files from a Windows folder?
2. Can iOS Safari stream those files over Tailscale without codec or format issues?
3. Do your actual file formats (MP3, M4B, M4A) play correctly on iPhone?

---

## Prerequisites

- Rung 1 passed (dual audio works on iOS)
- Rung 2 passed (Tailscale + MagicDNS works)
- Node.js installed on Windows 11

---

## Step 1 — Install Node.js on Windows 11

1. Go to https://nodejs.org and download the LTS version
2. Run the installer with default settings
3. Open Command Prompt and verify:
   ```
   node --version
   npm --version
   ```
   Both should print version numbers.

---

## Step 2 — Set Up Your Audio Folder

Example test files:
- `02-chapter.mp3`
- `01-track.mp3`

The server expects subfolders — each subfolder is one playlist. Create this structure inside the project folder (or a dedicated audio folder):
```
Audioshelf\
  Book Title\
    02-chapter.mp3
  Album Title\
    01-track.mp3
```

**Naming convention:** prefix filenames with numbers for correct sort order. The server will sort alphabetically, so `01-`, `02-` etc. ensures correct track order.

Put 2-3 real files in each folder for testing. You don't need your full library yet.

---

## Step 3 — Create the Test Server

Create a new folder for the server code (separate from your audio folder):
```
C:\Users\YourName\Projects\audioshelf-server\
```

Inside it, create two files:

**`.env`**
```
AUDIO_DIR=C:\Users\YourName\Music\Audioshelf
PORT=8080
```

**`server.js`** — Claude will generate this in VS Code. See `RUNG_4_APP.md` for the full server spec. For Rung 3, you only need the file-serving portion:

The server must:
- Read `AUDIO_DIR` from `.env`
- Expose `GET /playlists` → returns JSON list of subfolders and their files
- Expose `GET /audio/:playlist/:filename` → streams the audio file with proper range request support (HTTP 206)
- Set correct `Content-Type` headers: `audio/mpeg` for MP3, `audio/mp4` for M4B and M4A
- Set `Accept-Ranges: bytes` header on all audio responses

Range request support is not optional — it is how browsers seek within audio files. Without it, the progress bar won't work and iOS may refuse to play the file.

**Install dependencies:**
```
npm init -y
npm install express dotenv
```

**Run the server:**
```
node server.js
```

---

## Step 4 — Test File Streaming

**Local test first (same machine):**
Open a browser on Windows and go to:
```
http://localhost:8080/playlists
```
You should see a JSON response listing your folders and files.

Then try loading an audio file directly:
```
http://localhost:8080/audio/Book Title/01-chapter-one.mp3
```
It should stream and play in the browser.

**Remote test (iPhone on LTE):**
With Tailscale connected and WiFi off on iPhone, open Safari:
```
http://audio-host.<tailnet>.ts.net:8080/playlists
```
Then try loading a direct audio URL in Safari. It should play.

**Dual-audio end-to-end test:**
Update the `src` attributes in `test_dual_audio.html` to point at the Node.js server URLs instead of local relative paths, e.g.:
```
src="http://audio-host.<tailnet>.ts.net:8080/audio/Book Title/02-chapter.mp3"
```
Then load the test page over Tailscale and run the full dual-audio + lock screen test from Rung 1. This confirms the Web Audio API approach still works with the real server.

---

## What to Check on iPhone

| Test | Expected | Pass/Fail |
|---|---|---|
| `/playlists` returns JSON | Yes | |
| MP3 file streams and plays | Yes | |
| M4B file streams and plays | Yes (if you have any) | |
| Seeking works (drag progress bar) | Yes — requires range requests | |
| Audio continues when phone locks | Context interrupts on lock — should auto-pause and resume cleanly via lock screen controls (see Rung 1 findings) | |

---

## Common Issues

**Seeking doesn't work / progress bar jumps back**
Range requests not implemented correctly. The server must handle the `Range` request header and return HTTP 206 with `Content-Range` header.

**M4B won't play**
iOS Safari supports M4B but it must be served with `Content-Type: audio/mp4`. If served as `application/octet-stream` it may not play. Fix the Content-Type in the server.

**Files with spaces in names cause 404**
URL-encode filenames in requests. The server should use `decodeURIComponent` on path parameters.

**Windows Firewall blocks port 8080**
Add an inbound rule for TCP 8080, or test with firewall temporarily disabled. This was not an issue in Rung 2 — if it was already unblocked then, it should be fine here.

**Audio files don't load in the dual-audio test (silence, no error)**
`createMediaElementSource` requires same-origin audio. If the test page is served from the Node.js server and the audio src URLs point to the same server, this is fine. Do not serve the HTML from one origin and audio from another.

---

## Outcomes

**Files stream and seek correctly on iPhone via LTE → PASS**
Proceed to `RUNG_4_APP.md` — build the full app.

**Streaming works but M4B doesn't play → PARTIAL**
Convert M4B files to MP3 using a free tool (e.g. VLC: Media → Convert → select MP3). Note this as a known constraint. Not a blocker.

**Seeking doesn't work → FIX before proceeding**
The full app depends on range requests for position saving to be meaningful.

---

## Results — PASS

- `/roots` returns correct JSON over Tailscale on LTE ✓
- `/browse?root=Audioshelf` returns both folders ✓
- `/files` returns the test audiobook chapters in sorted order ✓
- Server architecture changed from single `AUDIO_DIR` to `roots.json` (multiple roots, any drive)
- API endpoints: `/roots`, `/browse`, `/files`, `/audio` — see updated `RUNG_4_APP.md`

**Proceed to `RUNG_4_APP.md` to build the full application.**
