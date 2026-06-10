require('dotenv').config();
const express = require('express');
const fs = require('fs');
const path = require('path');
const mm = require('music-metadata');

const app = express();
const PORT = process.env.PORT || 8080;

const LOG_FILE = path.join(__dirname, 'logs', 'gapless-debug.jsonl');
const logsDir  = path.join(__dirname, 'logs');
if (!fs.existsSync(logsDir)) fs.mkdirSync(logsDir);

function writeLog(data) {
  try {
    if (fs.statSync(LOG_FILE).size > 5 * 1024 * 1024) {
      fs.rmSync(LOG_FILE + '.1', { force: true });
      fs.renameSync(LOG_FILE, LOG_FILE + '.1');
    }
  } catch {}
  fs.appendFileSync(LOG_FILE, JSON.stringify({ ts: new Date().toISOString(), ...data }) + '\n');
}

const AUDIO_EXTENSIONS = new Set(['.mp3', '.m4a', '.m4b', '.aac', '.wav', '.flac']);
const CONTENT_TYPES = {
  '.mp3':  'audio/mpeg',
  '.m4a':  'audio/mp4',
  '.m4b':  'audio/mp4',
  '.aac':  'audio/aac',
  '.wav':  'audio/wav',
  '.flac': 'audio/flac',
};

// Load roots config
const roots = JSON.parse(fs.readFileSync(path.join(__dirname, 'roots.json'), 'utf8'));
const rootMap = Object.fromEntries(roots.map(r => [r.name, path.resolve(r.path)]));

function resolveAudioPath(rootName, relPath) {
  const rootAbs = rootMap[rootName];
  if (!rootAbs) return null;
  const resolved = path.resolve(rootAbs, relPath || '');
  // Prevent path traversal
  if (!resolved.startsWith(rootAbs)) return null;
  return resolved;
}

function isAudioFile(filename) {
  return AUDIO_EXTENSIONS.has(path.extname(filename).toLowerCase());
}

// Recursively collect all audio files under a directory, sorted by full path
function collectAudioFiles(dir, baseDir, results = []) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectAudioFiles(full, baseDir, results);
    } else if (entry.isFile() && isAudioFile(entry.name)) {
      results.push(path.relative(baseDir, full).replace(/\\/g, '/'));
    }
  }
  return results;
}

app.use(express.json());

// Serve index.html with auto-versioned asset URLs so iOS Safari PWA cache busts on file change
app.get('/', (req, res) => {
  let html = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
  const jsv  = fs.statSync(path.join(__dirname, 'public', 'app.js')).mtimeMs;
  const cssv = fs.statSync(path.join(__dirname, 'public', 'style.css')).mtimeMs;
  html = html
    .replace(/\/app\.js(\?v=[^"]*)?/, `/app.js?v=${jsv}`)
    .replace(/\/style\.css(\?v=[^"]*)?/, `/style.css?v=${cssv}`);
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Content-Type', 'text/html');
  res.send(html);
});

app.use(express.static(path.join(__dirname, 'public'), {
  etag: false,
  maxAge: 0,
  setHeaders(res, filePath) {
    const lower = filePath.toLowerCase();
    if (lower.endsWith('.html') || lower.endsWith('.js') || lower.endsWith('.css')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    }
  },
}));

// Serve eruda dev tool — only requested when ?debug=1 is in the URL
app.get('/eruda.js', (req, res) => {
  res.sendFile(path.join(__dirname, 'node_modules', 'eruda', 'eruda.js'));
});

// List roots (names only — paths stay server-side)
app.get('/roots', (req, res) => {
  res.json(roots.map(r => ({ name: r.name })));
});

// Browse one level of a root
app.get('/browse', (req, res) => {
  const { root, path: relPath = '' } = req.query;
  const abs = resolveAudioPath(root, relPath);
  if (!abs) return res.status(400).json({ error: 'Invalid root or path' });
  if (!fs.existsSync(abs)) return res.status(404).json({ error: 'Path not found' });

  const entries = fs.readdirSync(abs, { withFileTypes: true });
  const folders = [];
  const files = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.isDirectory()) {
      folders.push(entry.name);
    } else if (entry.isFile() && isAudioFile(entry.name)) {
      files.push(entry.name);
    }
  }
  res.json({ folders, files });
});

// Recursively list all audio files under a path (for loading into a player)
app.get('/files', (req, res) => {
  const { root, path: relPath = '' } = req.query;
  const abs = resolveAudioPath(root, relPath);
  if (!abs) return res.status(400).json({ error: 'Invalid root or path' });
  if (!fs.existsSync(abs)) return res.status(404).json({ error: 'Path not found' });

  const files = collectAudioFiles(abs, rootMap[root]);
  res.json({ files });
});

// Stream an audio file with range request support
app.get('/audio', (req, res) => {
  const { root, path: relPath } = req.query;
  if (!relPath) return res.status(400).json({ error: 'path required' });

  const abs = resolveAudioPath(root, relPath);
  if (!abs) return res.status(400).json({ error: 'Invalid root or path' });
  if (!fs.existsSync(abs)) return res.status(404).json({ error: 'File not found' });

  const ext = path.extname(abs).toLowerCase();
  const contentType = CONTENT_TYPES[ext] || 'application/octet-stream';
  const stat = fs.statSync(abs);
  const fileSize = stat.size;
  const rangeHeader = req.headers.range;

  if (rangeHeader) {
    const [startStr, endStr] = rangeHeader.replace('bytes=', '').split('-');
    const start = parseInt(startStr, 10);
    const end = endStr ? parseInt(endStr, 10) : fileSize - 1;
    const chunkSize = end - start + 1;

    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': contentType,
    });
    fs.createReadStream(abs, { start, end }).pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Length': fileSize,
      'Accept-Ranges': 'bytes',
      'Content-Type': contentType,
    });
    fs.createReadStream(abs).pipe(res);
  }
});

// Audio file metadata (cached in memory for the server's lifetime)
const metaCache = new Map();

app.get('/metadata', async (req, res) => {
  const resolved = resolveAudioPath(req.query.root, req.query.path);
  if (!resolved) return res.status(400).json({});
  if (metaCache.has(resolved)) return res.json(metaCache.get(resolved));
  try {
    const meta = await mm.parseFile(resolved, { duration: true });
    const result = {
      title:    meta.common.title        || null,
      artist:   meta.common.artist       || null,
      album:    meta.common.album        || null,
      trackNo:  meta.common.track?.no    || null,
      duration: meta.format.duration     || null,
    };
    metaCache.set(resolved, result);
    scheduleCacheSave();
    res.json(result);
  } catch {
    res.json({});
  }
});

// Album art (extracted from embedded tags, cached separately from metadata)
const artCache = new Map();

app.get('/albumart', async (req, res) => {
  const resolved = resolveAudioPath(req.query.root, req.query.path);
  if (!resolved) return res.status(400).end();
  if (artCache.has(resolved)) {
    const cached = artCache.get(resolved);
    if (!cached) return res.status(404).end();
    res.set('Content-Type', cached.type);
    res.set('Cache-Control', 'public, max-age=86400');
    return res.send(cached.data);
  }
  // 1. Try embedded cover art
  try {
    const meta = await mm.parseFile(resolved, { skipCovers: false });
    const pic  = meta.common.picture?.[0];
    if (pic) {
      const type = pic.format?.startsWith('image/') ? pic.format : `image/${pic.format || 'jpeg'}`;
      const result = { type, data: Buffer.from(pic.data) };
      artCache.set(resolved, result);
      res.set('Content-Type', result.type);
      res.set('Cache-Control', 'public, max-age=86400');
      return res.send(result.data);
    }
  } catch {}

  // 2. Fallback: look for cover.jpg / folder.jpg in the same directory
  const dir = path.dirname(resolved);
  for (const name of ['cover.jpg', 'cover.jpeg', 'cover.png', 'folder.jpg', 'Folder.jpg', 'Cover.jpg']) {
    const coverPath = path.join(dir, name);
    if (fs.existsSync(coverPath)) {
      const type = name.endsWith('.png') ? 'image/png' : 'image/jpeg';
      const data = fs.readFileSync(coverPath);
      artCache.set(resolved, { type, data });
      res.set('Content-Type', type);
      res.set('Cache-Control', 'public, max-age=86400');
      return res.send(data);
    }
  }

  artCache.set(resolved, null);
  res.status(404).end();
});

// Gapless playback metadata
const gaplessCache = new Map();

// Persist the JSON-serializable caches across restarts (art stays in memory —
// binary, and clients cache it via Cache-Control anyway)
const CACHE_FILE = path.join(__dirname, 'cache.json');
let cacheSaveTimer = null;

function scheduleCacheSave() {
  if (cacheSaveTimer) return;
  cacheSaveTimer = setTimeout(() => {
    cacheSaveTimer = null;
    const payload = {
      meta:    Object.fromEntries(metaCache),
      gapless: Object.fromEntries(gaplessCache),
    };
    fs.writeFile(CACHE_FILE, JSON.stringify(payload), () => {});
  }, 2000);
}

try {
  const saved = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
  for (const [k, v] of Object.entries(saved.meta    || {})) metaCache.set(k, v);
  for (const [k, v] of Object.entries(saved.gapless || {})) gaplessCache.set(k, v);
} catch {}

app.get('/gapless', async (req, res) => {
  const resolved = resolveAudioPath(req.query.root, req.query.path);
  if (!resolved) return res.status(400).json({ error: 'Invalid root or path' });
  if (!fs.existsSync(resolved)) return res.status(404).json({ error: 'File not found' });

  if (gaplessCache.has(resolved)) return res.json(gaplessCache.get(resolved));

  try {
    const meta = await mm.parseFile(resolved, { duration: true, includeChapters: false });
    const duration = meta.format.duration || null;

    let encoderDelay = null;
    let encoderPadding = null;
    let totalSamples = null;
    let source = null;

    // 1. iTunSMPB ID3 tag — preferred, format-agnostic
    const nativeTags = meta.native || {};
    for (const tagSet of Object.values(nativeTags)) {
      const tag = tagSet.find(t => t.id === 'iTunSMPB');
      if (tag) {
        const parts = String(tag.value).trim().split(/\s+/);
        if (parts.length >= 4) {
          encoderDelay   = parseInt(parts[1], 16);
          encoderPadding = parseInt(parts[2], 16);
          totalSamples   = parseInt(parts[3], 16);
          source = 'iTunSMPB';
        }
        break;
      }
    }

    // 2. music-metadata format fields (may be parsed from stream header)
    if (source === null && meta.format.encoderDelay != null) {
      encoderDelay   = meta.format.encoderDelay;
      encoderPadding = meta.format.encoderPadding || 0;
      totalSamples   = null;
      source = 'format';
    }

    const result = source
      ? { source, encoderDelay, encoderPadding, totalSamples, duration }
      : { source: null, duration };

    gaplessCache.set(resolved, result);
    scheduleCacheSave();
    writeLog({
      event: 'gapless_query', file: req.query.path, ...result,
      // raw diagnostics — remove once metadata path is confirmed working
      _format: {
        encoderDelay:   meta.format.encoderDelay   ?? null,
        encoderPadding: meta.format.encoderPadding ?? null,
        codec:          meta.format.codec          ?? null,
        tool:           meta.format.tool           ?? null,
        codecProfile:   meta.format.codecProfile   ?? null,
      },
      _nativeKeys: Object.keys(meta.native || {}),
    });
    res.json(result);
  } catch (err) {
    writeLog({ event: 'gapless_error', file: req.query.path, error: err.message });
    res.status(500).json({ error: err.message });
  }
});

// Client-side diagnostic log ingestion
app.post('/log', (req, res) => {
  writeLog(req.body);
  res.json({ ok: true });
});

// State persistence
const STATE_FILE = path.join(__dirname, 'state.json');
const DEFAULT_STATE = {
  playerA: { root: null, folder: null, trackIndex: 0, position: 0 },
  playerB: { queue: [], queueIndex: 0, trackIndex: 0, position: 0 },
};

app.get('/state', (req, res) => {
  if (!fs.existsSync(STATE_FILE)) return res.json(DEFAULT_STATE);
  res.json(JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')));
});

app.post('/state', (req, res) => {
  fs.writeFileSync(STATE_FILE, JSON.stringify(req.body, null, 2));
  res.json({ ok: true });
});

app.listen(PORT, () => {
  console.log(`Dual Source Audio running on http://localhost:${PORT}`);
  console.log(`Roots: ${roots.map(r => r.name).join(', ')}`);
});
