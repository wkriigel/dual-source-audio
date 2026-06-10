// ─── DOM refs ─────────────────────────────────────────────────────────────────

const audioA      = document.getElementById('audio-a');
const audioA2     = document.getElementById('audio-a2');
const audioB      = document.getElementById('audio-b');
const audioB2     = document.getElementById('audio-b2');
const btnAPlay    = document.getElementById('btn-a-play');
const btnAPause   = document.getElementById('btn-a-pause');
const btnAPrev    = document.getElementById('btn-a-prev');
const btnANext    = document.getElementById('btn-a-next');
const btnAStop    = document.getElementById('btn-a-stop');
const btnACue     = document.getElementById('btn-a-cue');
const btnARev     = document.getElementById('btn-a-rev');
const titleA      = document.getElementById('title-a');
const trackCountA = document.getElementById('track-count-a');
const queueTimeA  = document.getElementById('queue-time-a');
const artA        = document.getElementById('art-a');
const artAPh      = document.getElementById('art-a-ph');
const btnBPlay    = document.getElementById('btn-b-play');
const btnBPause   = document.getElementById('btn-b-pause');
const btnBPrev    = document.getElementById('btn-b-prev');
const btnBNext    = document.getElementById('btn-b-next');
const btnBStop    = document.getElementById('btn-b-stop');
const btnBRev     = document.getElementById('btn-b-rev');
const btnBCue     = document.getElementById('btn-b-cue');
const titleB      = document.getElementById('title-b');
const trackCountB = document.getElementById('track-count-b');
const queueTimeB  = document.getElementById('queue-time-b');
const artB        = document.getElementById('art-b');
const artBPh      = document.getElementById('art-b-ph');
const btnQueueA   = document.getElementById('btn-queue-a');
const btnQueueB   = document.getElementById('btn-queue-b');

const seekA  = document.getElementById('seek-a');
const seekB  = document.getElementById('seek-b');
const grillA = document.getElementById('grill-a');
const grillB = document.getElementById('grill-b');

const overlaySheet  = document.getElementById('overlay-sheet');
const panelQueue    = document.getElementById('panel-queue');
const panelBrowser  = document.getElementById('panel-browser');
const qpTitle    = document.getElementById('qp-title');
const qpItems    = document.getElementById('qp-items');
const qpSummary  = document.getElementById('qp-summary');
const qpCount    = document.getElementById('qp-count');
const qpTotalDur = document.getElementById('qp-total-dur');
const btnSheetClose = document.getElementById('btn-sheet-close');
const btnSheetClear = document.getElementById('btn-sheet-clear');
const btnSheetAdd   = document.getElementById('btn-sheet-add');

const browserCrumb  = document.getElementById('browser-crumb');
const browserItems  = document.getElementById('browser-items');
const btnBrowserUp  = document.getElementById('btn-browser-up');
const levelKnobPointer = document.getElementById('level-knob-pointer');
const levelKnobNoise   = document.getElementById('level-knob-noise');
const levelKnobWrap    = document.querySelector('.level-knob-wrap');
const meterElA         = document.getElementById('meter-a');
const meterElB         = document.getElementById('meter-b');

const LEVEL_KNOB = Object.freeze({
  minAngle: -135,
  maxAngle: 135,
  centerX: 130.5,
  centerY: 126.5,
});

// Active/preload pointers — swap on auto-advance for gapless playback
let activeA = audioA, preloadA = audioA2;
let activeB = audioB, preloadB = audioB2;

// ─── Web Audio (single AudioContext — iOS dual-stream architecture) ───────────

let audioCtx, gainNodeA, gainNodeB, gainAFade, gainAStream, gainBFade, gainBStream;
let analyserA, analyserB, meterStateA, meterStateB;
let bClipCheck = 0; // frames remaining to watch for amplitude jump after a transition
let mixBalance = 0;
let resumeA = false, resumeB = false;

function initAudioContext() {
  if (audioCtx) return;
  audioCtx = new (window.AudioContext || window.webkitAudioContext)();

  // All four elements created at init — createMediaElementSource is one-time-per-element
  gainNodeA = audioCtx.createGain();
  gainNodeB = audioCtx.createGain();
  gainAFade   = audioCtx.createGain(); // declick — A AudioBufferSourceNodes connect here
  gainAStream = audioCtx.createGain(); // declick — A <audio> stream fallback connects here
  gainBFade   = audioCtx.createGain(); // declick — B AudioBufferSourceNodes connect here
  gainBStream = audioCtx.createGain(); // declick — B <audio> stream fallback connects here
  gainAFade.connect(gainNodeA);
  gainAStream.connect(gainNodeA);
  gainBFade.connect(gainNodeB);
  gainBStream.connect(gainNodeB);
  [audioA, audioA2].forEach(el => audioCtx.createMediaElementSource(el).connect(gainAStream));
  [audioB, audioB2].forEach(el => audioCtx.createMediaElementSource(el).connect(gainBStream));
  gainNodeA.connect(audioCtx.destination);
  gainNodeB.connect(audioCtx.destination);
  applyMix(mixBalance);

  analyserA = audioCtx.createAnalyser(); analyserA.fftSize = 2048;
  analyserB = audioCtx.createAnalyser(); analyserB.fftSize = 2048;
  gainNodeA.connect(analyserA);
  gainNodeB.connect(analyserB);
  meterStateA = { buf: new Float32Array(2048), rms: 0, peak: 0, peakAt: 0 };
  meterStateB = { buf: new Float32Array(2048), rms: 0, peak: 0, peakAt: 0 };

  // Inaudible oscillator keeps audio graph alive when both tracks are silent
  const osc = audioCtx.createOscillator();
  const oscGain = audioCtx.createGain();
  oscGain.gain.value = 0.00001;
  osc.connect(oscGain); oscGain.connect(audioCtx.destination);
  osc.start();

  audioCtx.onstatechange = () => {
    const state = audioCtx.state;
    postLog({ event: 'ctx_state_change', state, aIsPlaying, bIsPlaying, aBuffer: !!aBuffer, bBuffer: !!bBuffer, resumeA, resumeB });
    if (state === 'interrupted' || state === 'suspended') {
      const pa = aIsPlaying;
      const pb = bIsPlaying;
      if (pa || pb) {
        resumeA = pa; resumeB = pb;
        if (pa) pauseSource('a');
        if (pb) pauseSource('b');
      }
    }
  };
}

async function resumeWithFade() {
  if (!audioCtx || audioCtx.state === 'running') return;
  postLog({ event: 'resume_with_fade', ctxState: audioCtx.state, resumeA, resumeB });
  gainNodeA.gain.cancelScheduledValues(audioCtx.currentTime);
  gainNodeB.gain.cancelScheduledValues(audioCtx.currentTime);
  gainNodeA.gain.setValueAtTime(0, audioCtx.currentTime);
  gainNodeB.gain.setValueAtTime(0, audioCtx.currentTime);
  try {
    await Promise.race([audioCtx.resume(), new Promise(r => setTimeout(r, 500))]);
  } catch (e) {}
  const t  = audioCtx.currentTime;
  const mx = (mixBalance + 1) / 2;
  gainNodeA.gain.linearRampToValueAtTime(Math.cos(mx * Math.PI / 2), t + 0.25);
  gainNodeB.gain.linearRampToValueAtTime(Math.sin(mx * Math.PI / 2), t + 0.25);
}

// ─── Meter ────────────────────────────────────────────────────────────────────

const DB_FLOOR     = -48; // visual sensitivity trim — narrower floor makes mix-knob changes more visible on meter
const PEAK_HOLD_MS = 1500;
const PEAK_DECAY   = 1 / 90; // display units per frame; ~1.5s fall at 60fps

function dbToPos(amplitude) {
  if (amplitude <= 0) return 0;
  const db = 20 * Math.log10(amplitude);
  return Math.max(0, Math.min(1, (db - DB_FLOOR) / -DB_FLOOR));
}

function tickMeter(analyser, state, el, now, cap) {
  analyser.getFloatTimeDomainData(state.buf);
  const n = state.buf.length;
  let sum = 0, instPeak = 0;
  for (let i = 0; i < n; i++) {
    const v = Math.abs(state.buf[i]);
    if (v > instPeak) instPeak = v;
    sum += v * v;
  }
  const rmsPos  = dbToPos(Math.sqrt(sum / n));
  const peakPos = dbToPos(instPeak);

  const k = rmsPos > state.rms ? 0.6 : 0.08;
  state.rms += (rmsPos - state.rms) * k;

  if (peakPos >= state.peak) {
    state.peak   = peakPos;
    state.peakAt = now;
  } else if (now - state.peakAt > PEAK_HOLD_MS) {
    state.peak = Math.max(state.rms, state.peak - PEAK_DECAY);
  }

  const showCap = cap >= 0;
  el.classList.toggle('knob-active', showCap);
  el.style.setProperty('--mr', state.rms.toFixed(4));
  el.style.setProperty('--mp', (showCap ? cap : state.peak).toFixed(4));
}

function meterLoop() {
  requestAnimationFrame(meterLoop);
  if (!audioCtx || document.hidden) return;
  const now      = performance.now();
  const capActive = now < knobActiveUntil;
  let capA = -1, capB = -1;
  if (capActive) {
    const t = (mixBalance + 1) / 2;
    capA = dbToPos(Math.cos(t * Math.PI / 2));
    capB = dbToPos(Math.sin(t * Math.PI / 2));
  }
  tickMeter(analyserA, meterStateA, meterElA, now, capA);
  tickMeter(analyserB, meterStateB, meterElB, now, capB);
  if (bClipCheck > 0 && analyserB) {
    bClipCheck--;
    const td = new Float32Array(analyserB.fftSize);
    analyserB.getFloatTimeDomainData(td);
    let maxAmp = 0;
    for (let i = 0; i < td.length; i++) {
      const a = Math.abs(td[i]);
      if (a > maxAmp) maxAmp = a;
    }
    if (maxAmp > 0.5) {
      postLog({ event: 'clip_detected', deck: 'b', maxAmp: maxAmp.toFixed(4),
                framesRemaining: bClipCheck, audioCtxNow: audioCtx.currentTime,
                bIsPlaying, gainBFadeValue: gainBFade.gain.value });
      bClipCheck = 0; // one report per transition
    }
  }
}

// ─── Player state ─────────────────────────────────────────────────────────────

let queueA      = []; // [{ root, folder, files:[], name }]
let flatTracksA = []; // [{ queueIdx, root, file }]
let trackIdxA   = 0;
let seekingA    = false;

let queueB      = [];
let flatTracksB = [];
let trackIdxB   = 0;
let seekingB    = false;
let stopFlagB   = false;

// Player B AudioBufferSourceNode state
let bBuffer        = null;   // current decoded AudioBuffer
let bNextBuffer    = null;   // pre-decoded next track
let bSource              = null;   // current AudioBufferSourceNode
let bConcatBoundaryTimer = null;   // setTimeout handle — fires state update at track boundary inside concat buffer
let bConcatBoundaryTime  = null;   // audioCtx time when next track's content begins in the concat buffer
let bTrackStartTime = 0;     // audioCtx.currentTime when current track started
let bPauseOffset   = null;   // seconds into buffer where paused; null when playing
let bDuration      = 0;      // trimmed buffer duration in seconds
let bIsPlaying     = false;
let bNextLoadToken = 0;      // increment to cancel stale preloads
let bRestorePos    = 0;      // position to restore on first play after state load
let bStreamMode    = false;  // true when using activeB (<audio>) for tracks too long to decode

// Player A AudioBufferSourceNode state — symmetric with B; see GAPLESS_PLAYBACK.md
let aBuffer        = null;
let aNextBuffer    = null;
let aSource              = null;
let aConcatBoundaryTimer = null;
let aConcatBoundaryTime  = null;
let aTrackStartTime = 0;
let aPauseOffset   = null;
let aDuration      = 0;
let aIsPlaying     = false;
let aNextLoadToken = 0;
let aRestorePos    = 0;
let aStreamMode    = false;  // true when using audioA (<audio>) for tracks too long to decode

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatTime(sec) {
  if (!isFinite(sec) || sec < 0) return '0:00';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) return `${h}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
  return `${m}:${String(s).padStart(2,'0')}`;
}

function baseName(file) {
  return file.split('/').pop().replace(/\.[^.]+$/, '');
}

function audioUrl(root, filePath) {
  return `/audio?root=${encodeURIComponent(root)}&path=${encodeURIComponent(filePath)}`;
}

function metaUrl(root, filePath) {
  return `/metadata?root=${encodeURIComponent(root)}&path=${encodeURIComponent(filePath)}`;
}

function artUrl(root, filePath) {
  return `/albumart?root=${encodeURIComponent(root)}&path=${encodeURIComponent(filePath)}`;
}

function setPlaybackState(state) {
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = state;
}

async function apiFetch(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
}

function gaplessUrl(root, filePath) {
  return `/gapless?root=${encodeURIComponent(root)}&path=${encodeURIComponent(filePath)}`;
}

function postLog(data) {
  fetch('/log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }).catch(() => {});
}

// Accessor object for per-deck engine state — lets shared engine functions read/write
// deck-specific variables without branching at every reference.
function getDeck(deck) {
  const a = deck === 'a';
  return {
    get buf()     { return a ? aBuffer            : bBuffer; },            set buf(v)    { if(a) aBuffer            = v; else bBuffer            = v; },
    get nxt()     { return a ? aNextBuffer        : bNextBuffer; },        set nxt(v)    { if(a) aNextBuffer        = v; else bNextBuffer        = v; },
    get src()     { return a ? aSource            : bSource; },            set src(v)    { if(a) aSource            = v; else bSource            = v; },
    get cbt()     { return a ? aConcatBoundaryTimer : bConcatBoundaryTimer; }, set cbt(v){ if(a) aConcatBoundaryTimer = v; else bConcatBoundaryTimer = v; },
    get cbtime()  { return a ? aConcatBoundaryTime  : bConcatBoundaryTime; },  set cbtime(v){ if(a) aConcatBoundaryTime  = v; else bConcatBoundaryTime  = v; },
    get tst()     { return a ? aTrackStartTime    : bTrackStartTime; },    set tst(v)    { if(a) aTrackStartTime    = v; else bTrackStartTime    = v; },
    get po()      { return a ? aPauseOffset       : bPauseOffset; },       set po(v)     { if(a) aPauseOffset       = v; else bPauseOffset       = v; },
    get dur()     { return a ? aDuration          : bDuration; },          set dur(v)    { if(a) aDuration          = v; else bDuration          = v; },
    get playing() { return a ? aIsPlaying         : bIsPlaying; },         set playing(v){ if(a) aIsPlaying         = v; else bIsPlaying         = v; },
    get token()   { return a ? aNextLoadToken     : bNextLoadToken; },     set token(v)  { if(a) aNextLoadToken     = v; else bNextLoadToken     = v; },
    get rpos()    { return a ? aRestorePos        : bRestorePos; },        set rpos(v)   { if(a) aRestorePos        = v; else bRestorePos        = v; },
    get stream()  { return a ? aStreamMode        : bStreamMode; },        set stream(v) { if(a) aStreamMode        = v; else bStreamMode        = v; },
    get gFade()   { return a ? gainAFade          : gainBFade; },
    get gStream() { return a ? gainAStream        : gainBStream; },
    get stEl()    { return a ? audioA             : activeB; },
    get tracks()  { return a ? flatTracksA        : flatTracksB; },
    get tidx()    { return a ? trackIdxA          : trackIdxB; },          set tidx(v)   { if(a) trackIdxA          = v; else trackIdxB          = v; },
    get seeker()  { return a ? seekA              : seekB; },
    id: deck,
  };
}

function getCurrentTime(deck) {
  const a = deck === 'a';
  if (a ? aStreamMode : bStreamMode)        return a ? audioA.currentTime   : activeB.currentTime;
  const po = a ? aPauseOffset : bPauseOffset;
  if (po !== null) return po;
  if (!(a ? aIsPlaying : bIsPlaying) || !audioCtx) return a ? aRestorePos  : bRestorePos;
  const tst = a ? aTrackStartTime : bTrackStartTime;
  const dur = a ? aDuration       : bDuration;
  return Math.max(0, Math.min(audioCtx.currentTime - tst, dur));
}

function trimBuffer(buf, delayFrames, totalFrames) {
  const length = Math.min(totalFrames, buf.length - delayFrames);
  if (length <= 0 || (delayFrames === 0 && length === buf.length)) return buf;
  const out = new AudioBuffer({ length, numberOfChannels: buf.numberOfChannels, sampleRate: buf.sampleRate });
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    out.copyToChannel(buf.getChannelData(ch).subarray(delayFrames, delayFrames + length), ch);
  }
  return out;
}

// Parse LAME gapless info from raw MP3 bytes before decodeAudioData transfers the buffer.
// LAME CBR files embed encoder delay + padding in the Info/Xing frame's LAME extension tag.
// Returns { delay, padding } in samples, or null if not found.
function parseLameGapless(arrayBuf) {
  const b = new Uint8Array(arrayBuf);
  let pos = 0;
  // Skip ID3v2 tag
  if (b.length > 10 && b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) {
    const sz = ((b[6] & 0x7F) << 21) | ((b[7] & 0x7F) << 14) | ((b[8] & 0x7F) << 7) | (b[9] & 0x7F);
    pos = 10 + sz + (b[5] & 0x10 ? 10 : 0);
  }
  // Find first MP3 sync word
  const limit = Math.min(b.length - 4, pos + 4096);
  while (pos < limit && !(b[pos] === 0xFF && (b[pos+1] & 0xE0) === 0xE0)) pos++;
  if (pos >= limit) return null;
  // Side info size depends on MPEG version and channel mode
  const mpegVer  = (b[pos+1] >> 3) & 0x3;   // 3=MPEG1, 2=MPEG2, 0=MPEG2.5
  const chanMode = (b[pos+3] >> 6) & 0x3;    // 3=mono
  const sideInfo = mpegVer === 3 ? (chanMode === 3 ? 17 : 32) : (chanMode === 3 ? 9 : 17);
  // Xing/Info is the first 4 bytes of the frame's main data
  const xingPos = pos + 4 + sideInfo;
  if (xingPos + 4 > b.length) return null;
  const xSig = String.fromCharCode(b[xingPos], b[xingPos+1], b[xingPos+2], b[xingPos+3]);
  if (xSig !== 'Xing' && xSig !== 'Info') return null;
  // LAME extension is at fixed offset 120 from Xing/Info tag
  // (LAME always writes all Xing fields: 4 sig + 4 flags + 4 frames + 4 bytes + 100 TOC + 4 quality = 120)
  const lamePos = xingPos + 120;
  if (lamePos + 22 > b.length) return null;
  if (String.fromCharCode(b[lamePos], b[lamePos+1], b[lamePos+2], b[lamePos+3]) !== 'LAME') return null;
  // Gapless bytes 19-21 of LAME tag: high 12 bits = encoder delay, low 12 bits = encoder padding
  const delay   = (b[lamePos+19] << 4) | (b[lamePos+20] >> 4);
  const padding = ((b[lamePos+20] & 0xF) << 8) | b[lamePos+21];
  if (delay === 0 && padding === 0) return null;
  return { delay, padding };
}

async function fetchAndDecode(deck, root, file, knownGapless) {
  initAudioContext();
  // If gapless was already fetched by the caller, skip re-fetching it
  const [audioRes, gaplessRes] = await Promise.all([
    fetch(audioUrl(root, file)),
    knownGapless !== undefined ? Promise.resolve(null) : fetch(gaplessUrl(root, file)).catch(() => null),
  ]);
  if (!audioRes.ok) throw new Error(`audio ${audioRes.status}`);
  const gapless  = knownGapless ?? (gaplessRes?.ok ? await gaplessRes.json().catch(() => null) : null);
  const arrayBuf = await audioRes.arrayBuffer();
  // Parse LAME binary header before decodeAudioData transfers the buffer
  const lameInfo = !gapless?.source ? parseLameGapless(arrayBuf) : null;
  const decoded  = await audioCtx.decodeAudioData(arrayBuf);
  let delay   = gapless?.source ? (gapless.encoderDelay   ?? 0) : 0;
  let padding = gapless?.source ? (gapless.encoderPadding ?? 0) : 0;
  let total   = (gapless?.source && gapless.totalSamples)
    ? gapless.totalSamples
    : (decoded.length - delay - padding);
  let trimSource = gapless?.source ?? null;
  if (!gapless?.source) {
    if (lameInfo) {
      // Primary: exact delay/padding from LAME binary header
      delay = lameInfo.delay; padding = lameInfo.padding;
      total = decoded.length - delay - padding; trimSource = 'lame_header';
    } else if (decoded.length > 2400) {
      // Fallback: scan PCM for encoder silence. Threshold 0.02 clears LAME ringing (~0.001) while staying well
      // below real audio onset (~0.1+). Only runs when LAME header is absent.
      const ch = decoded.getChannelData(0);
      let d = 0; while (d < 1200 && Math.abs(ch[d]) < 0.02) d++;
      let p = 0; while (p < 1200 && Math.abs(ch[ch.length - 1 - p]) < 0.02) p++;
      if (d > 0 || p > 0) {
        delay = d; padding = p; total = decoded.length - d - p; trimSource = 'heuristic';
      }
    }
  }
  const buffer = trimBuffer(decoded, delay, Math.max(0, total));
  postLog({ event: 'decoded', deck, file, delay, padding, total, duration: buffer.duration, source: trimSource });
  return { buffer, gapless };
}

// Takes a getDeck() accessor object so callers can pass it directly without a second getDeck call.
function tryScheduleNext(dk) {
  if (!dk.nxt || !dk.playing || !audioCtx || dk.cbt) return;
  const now     = audioCtx.currentTime;
  const endTime = dk.tst + dk.dur;
  if (endTime - now < 0.5) return;

  const sr    = audioCtx.sampleRate;
  const numCh = Math.max(dk.buf.numberOfChannels, dk.nxt.numberOfChannels);
  const concatLen = dk.buf.length + dk.nxt.length;
  const concat = new AudioBuffer({ length: concatLen, numberOfChannels: numCh, sampleRate: sr });
  for (let c = 0; c < numCh; c++) {
    const dst   = concat.getChannelData(c);
    const srcN  = c < dk.buf.numberOfChannels ? dk.buf.getChannelData(c) : new Float32Array(dk.buf.length);
    const srcN1 = c < dk.nxt.numberOfChannels ? dk.nxt.getChannelData(c) : new Float32Array(dk.nxt.length);
    dst.set(srcN, 0);
    dst.set(srcN1, dk.buf.length);
  }

  const offset    = Math.min(now - dk.tst, dk.dur - 0.02);
  const concatSrc = audioCtx.createBufferSource();
  concatSrc.buffer = concat;
  concatSrc.connect(dk.gFade);
  concatSrc.start(now + 0.015, offset + 0.015);
  concatSrc.onended = () => onSourceEnded(dk.id, concatSrc);

  dk.gFade.gain.cancelScheduledValues(now);
  dk.gFade.gain.setTargetAtTime(0, now, 0.003);
  dk.src._manual = true;
  try { dk.src.stop(now + 0.015); } catch(e) {}
  dk.gFade.gain.setValueAtTime(0, now + 0.015);
  dk.gFade.gain.linearRampToValueAtTime(1, now + 0.030);
  dk.src = concatSrc;

  dk.cbtime = endTime;
  dk.cbt = setTimeout(() => onConcatBoundary(dk.id, concatSrc), Math.max(50, (endTime - now) * 1000 - 100));

  const ch0End   = dk.buf.getChannelData(0);
  const ch0Start = dk.nxt.getChannelData(0);
  const lastSamples  = Array.from(ch0End.subarray(Math.max(0, dk.buf.length - 8)));
  const firstSamples = Array.from(ch0Start.subarray(0, Math.min(8, dk.nxt.length)));
  postLog({ event: 'boundary_waveform', deck: dk.id,
            lastAbs:  Math.max(...lastSamples.map(v => Math.abs(v))),
            firstAbs: Math.max(...firstSamples.map(v => Math.abs(v))),
            last8: lastSamples.map(v => +v.toFixed(4)),
            first8: firstSamples.map(v => +v.toFixed(4)) });
  postLog({ event: 'next_scheduled', deck: dk.id, technique: 'concat_buffer',
            concatLen: concat.length, boundaryAt: endTime, timeUntil: endTime - now,
            audioCtxNow: now });
}

function onConcatBoundary(deck, concatSrc) {
  const dk = getDeck(deck);
  dk.cbt = null;
  if (dk.src !== concatSrc || !dk.playing) return;
  const isA     = deck === 'a';
  const tracks  = dk.tracks;
  // A doesn't loop; B wraps
  const nextIdx = isA ? dk.tidx + 1 : (dk.tidx + 1) % tracks.length;
  if (isA && nextIdx >= tracks.length) {
    // A exhausted — stop both per "A ends both" convention
    dk.playing = false; dk.src = null;
    setPlayerButtons('a', 'idle'); setPlaybackState('paused'); saveNow(); return;
  }
  dk.buf = dk.nxt; dk.nxt = null;
  dk.dur = dk.buf.duration;
  dk.tst = dk.cbtime; dk.cbtime = null;
  dk.tidx = nextIdx;
  if (!isA) bClipCheck = 2;
  if (isA) {
    updateTitleA(true); updateTrackCountA();
    const { root, file } = flatTracksA[trackIdxA];
    updateAlbumArt(artA, artAPh, root, file);
    refreshQueuePanelActive('a');
    updateMediaSession();
  } else {
    updateTitleB(true); updateTrackCountB();
    const { root, file } = flatTracksB[trackIdxB];
    updateAlbumArt(artB, artBPh, root, file);
    refreshQueuePanelActive('b');
  }
  preloadNextBuffer(deck);
  saveNow();
  postLog({ event: 'concat_boundary', deck, newTrackIdx: dk.tidx, audioCtxNow: audioCtx?.currentTime });
}

function onSourceEnded(deck, src) {
  const dk = getDeck(deck);
  if (src._manual || src !== dk.src) return;
  if (dk.cbt) { clearTimeout(dk.cbt); dk.cbt = null; dk.cbtime = null; }
  dk.playing = false; dk.src = null;
  const t = audioCtx.currentTime;
  postLog({ event: 'ended_fired', deck, trackIdx: dk.tidx,
            audioCtxNow: t, expectedEnd: dk.tst + dk.dur,
            delta: t - (dk.tst + dk.dur) });
  if (deck === 'a') advanceA(); else advanceB();
}

function startSource(deck, offset = 0, fadeIn = false, trigger = 'unknown') {
  const dk = getDeck(deck);
  if (dk.stream) { dk.stEl.pause(); dk.stream = false; }
  if (dk.cbt) { clearTimeout(dk.cbt); dk.cbt = null; dk.cbtime = null; }
  const hadSource = !!dk.src;
  if (dk.src) {
    dk.src._manual = true;
    const t = audioCtx.currentTime;
    dk.gFade.gain.cancelScheduledValues(t);
    dk.gFade.gain.setTargetAtTime(0, t, 0.003);
    dk.src.stop(t + 0.015);
    dk.src = null;
  }
  const src = audioCtx.createBufferSource();
  src.buffer = dk.buf;
  src.connect(dk.gFade);
  const now     = audioCtx.currentTime;
  // hadSource=true: wait 15ms for old source fade-out.
  // hadSource=false: 5ms for gain to settle across one render quantum before first sample.
  const startAt = hadSource ? now + 0.015 : now + 0.005;
  dk.tst     = startAt - offset;
  src.start(startAt, offset);
  dk.dur     = dk.buf.duration;
  dk.playing = true;
  dk.po      = null;
  dk.src     = src;
  src._manual = false;
  if (hadSource) {
    dk.gFade.gain.setValueAtTime(0, startAt);
    dk.gFade.gain.linearRampToValueAtTime(1, startAt + 0.015);
  } else {
    dk.gFade.gain.cancelScheduledValues(now);
    if (fadeIn) {
      dk.gFade.gain.setValueAtTime(0, now);
      dk.gFade.gain.setValueAtTime(0, startAt);
      dk.gFade.gain.linearRampToValueAtTime(1, startAt + 0.015);
    } else {
      dk.gFade.gain.value = 1;
    }
  }
  src.onended = () => onSourceEnded(deck, src);
  if (dk.nxt) tryScheduleNext(dk);
  setPlayerButtons(deck, 'playing');
  setPlaybackState('playing');
  if (deck === 'b') bClipCheck = 2;
  const technique = hadSource ? 'crossfade_handoff' : (fadeIn ? 'fade_in' : 'instant');
  postLog({ event: 'track_started', deck, trackIdx: dk.tidx, audioCtxNow: now, offset,
            trigger, technique, hadSource, fadeIn, ctxState: audioCtx.state, startAt,
            gainFadeValue: dk.gFade.gain.value });
}

function pauseSource(deck) {
  const dk = getDeck(deck);
  if (dk.stream) {
    if (!dk.playing) return;
    dk.po = dk.stEl.currentTime;
    dk.playing = false;
    if (audioCtx) {
      const now = audioCtx.currentTime;
      dk.gStream.gain.cancelScheduledValues(now);
      dk.gStream.gain.setTargetAtTime(0, now, 0.003);
    }
    setTimeout(() => dk.stEl.pause(), 20);
    setPlayerButtons(deck, 'paused');
    setPlaybackState('paused');
    postLog({ event: 'pause', deck, trackIdx: dk.tidx, position: dk.po, streamMode: true });
    return;
  }
  if (!dk.src || !dk.playing) return;
  postLog({ event: 'pause', deck, trackIdx: dk.tidx,
            position: Math.min(audioCtx.currentTime - dk.tst, dk.dur),
            ctxState: audioCtx.state });
  if (dk.cbt) { clearTimeout(dk.cbt); dk.cbt = null; dk.cbtime = null; }
  const now = audioCtx.currentTime;
  dk.po      = Math.min(now - dk.tst, dk.dur);
  dk.playing = false;
  const srcToStop = dk.src;
  dk.src = null;
  srcToStop._manual = true;
  if (audioCtx.state === 'running') {
    dk.gFade.gain.cancelScheduledValues(now);
    dk.gFade.gain.setValueAtTime(dk.gFade.gain.value, now);
    dk.gFade.gain.setTargetAtTime(0, now, 0.003);
    srcToStop.stop(now + 0.015);
  } else {
    try { srcToStop.stop(); } catch(e) {}
    dk.gFade.gain.value = 0;
  }
  setPlayerButtons(deck, 'paused');
  setPlaybackState('paused');
}

async function preloadNextBuffer(deck) {
  const dk = getDeck(deck);
  const tracks = dk.tracks;
  if (tracks.length < 2) return;
  const isA     = deck === 'a';
  // A doesn't loop — stop preloading at last track; B wraps
  const nextIdx = isA ? dk.tidx + 1 : (dk.tidx + 1) % tracks.length;
  if (isA && nextIdx >= tracks.length) return;
  const token = ++dk.token;
  const { root, file } = tracks[nextIdx];
  // Skip preload for very long tracks (would OOM iOS during decode) — they stream instead
  const gRes = await fetch(gaplessUrl(root, file)).catch(() => null);
  const g    = gRes?.ok ? await gRes.json().catch(() => null) : null;
  if (g?.duration > 600) {
    postLog({ event: 'preload_skip_long', deck, nextIdx, file, duration: g.duration });
    return;
  }
  try {
    const { buffer } = await fetchAndDecode(deck, root, file, g);
    if (token === dk.token) {
      dk.nxt = buffer;
      postLog({ event: 'next_buffer_ready', deck, nextIdx, audioCtxNow: audioCtx?.currentTime });
      tryScheduleNext(dk);
    }
  } catch(e) { console.warn(`preloadNextBuffer (${deck}):`, e); }
}

// Player latch states:
//   'playing' — play btn pressed,  pause btn clear
//   'paused'  — pause btn pressed, play btn clear
//   'idle'    — both clear (stop pressed, or queue cleared)
function setPlayerButtons(player, state) {
  const playBtn  = player === 'a' ? btnAPlay  : btnBPlay;
  const pauseBtn = player === 'a' ? btnAPause : btnBPause;
  playBtn.classList.toggle('btn-pressed',  state === 'playing');
  pauseBtn.classList.toggle('btn-pressed', state === 'paused');
}

function toNormalized(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.min(1, Math.max(0, n));
}

// ─── Mix knob ─────────────────────────────────────────────────────────────────

function applyMix(balance) {
  const t  = (balance + 1) / 2;
  const gA = Math.cos(t * Math.PI / 2);
  const gB = Math.sin(t * Math.PI / 2);
  if (gainNodeA) gainNodeA.gain.value = gA;
  if (gainNodeB) gainNodeB.gain.value = gB;
}

function updateKnobPointer(balance) {
  if (!levelKnobPointer) return;
  const angle = balance * 135;
  const t = `rotate(${angle.toFixed(2)} ${LEVEL_KNOB.centerX} ${LEVEL_KNOB.centerY})`;
  levelKnobPointer.setAttribute('transform', t);
  if (levelKnobNoise) levelKnobNoise.style.transform = `rotate(${angle.toFixed(2)}deg)`;
}

const KNOB_SENSITIVITY = 0.008;
let knobDragStartY = 0, knobDragStartMix = 0, knobDragging = false;
let knobActiveUntil = 0;

function onKnobDown(e) {
  e.preventDefault();
  levelKnobWrap.setPointerCapture(e.pointerId);
  levelKnobWrap.classList.add('knob-dragging');
  knobDragStartY   = e.clientY;
  knobDragStartMix = mixBalance;
  knobDragging     = true;
  knobActiveUntil  = performance.now() + 1500;
}

function onKnobMove(e) {
  if (!knobDragging) return;
  const dy = knobDragStartY - e.clientY;
  mixBalance = Math.max(-1, Math.min(1, knobDragStartMix + dy * KNOB_SENSITIVITY));
  applyMix(mixBalance);
  updateKnobPointer(mixBalance);
  knobActiveUntil = performance.now() + 1500;
}

function onKnobUp() {
  if (!knobDragging) return;
  levelKnobWrap.classList.remove('knob-dragging');
  knobDragging = false;
}

levelKnobWrap.addEventListener('pointerdown',   onKnobDown, { passive: false });
levelKnobWrap.addEventListener('pointermove',   onKnobMove);
levelKnobWrap.addEventListener('pointerup',     onKnobUp);
levelKnobWrap.addEventListener('pointercancel', onKnobUp);


function updateSeekVisualA(frac) {
  grillA.style.setProperty('--sp', frac ?? (aDuration ? getCurrentTime('a') / aDuration : 0));
}

function updateSeekVisualB(frac) {
  grillB.style.setProperty('--sp', frac ?? (bDuration ? getCurrentTime('b') / bDuration : 0));
}

function smartShorten(names) {
  if (names.length <= 1) return [...names];
  let prefix = names[0];
  for (const name of names.slice(1)) {
    while (prefix && !name.startsWith(prefix)) {
      const i = prefix.lastIndexOf(' ');
      prefix = i > 0 ? prefix.slice(0, i) : '';
    }
    if (!prefix) break;
  }
  if (prefix.length < 5) return [...names];
  return names.map(n => {
    const stripped = n.slice(prefix.length).replace(/^[\s\-_:]+/, '').trim();
    return stripped.length >= 2 ? stripped : n;
  });
}

// ─── Metadata cache ───────────────────────────────────────────────────────────

const metaCache = new Map();

async function prefetchMetadata(root, filePath) {
  const key = metaUrl(root, filePath);
  if (metaCache.has(key)) return metaCache.get(key);
  try {
    const r = await fetch(key);
    const data = r.ok ? await r.json() : {};
    metaCache.set(key, data);
    return data;
  } catch { return {}; }
}

// ─── Album art ────────────────────────────────────────────────────────────────

function updateAlbumArt(imgEl, phEl, root, file) {
  const url = artUrl(root, file);
  const img = new Image();
  img.onload = () => {
    imgEl.src = url;
    imgEl.classList.remove('hidden');
    phEl.classList.add('hidden');
  };
  img.onerror = () => {
    imgEl.classList.add('hidden');
    phEl.classList.remove('hidden');
  };
  img.src = url;
}

function clearAlbumArt(imgEl, phEl) {
  imgEl.classList.add('hidden');
  phEl.classList.remove('hidden');
  imgEl.src = '';
}

// ─── Queue total duration ─────────────────────────────────────────────────────

function calcQueueDuration(flatTracks) {
  let total = 0;
  for (const t of flatTracks) {
    const meta = metaCache.get(metaUrl(t.root, t.file));
    if (isFinite(meta?.duration)) total += meta.duration;
  }
  return total;
}

function calcQueuePosition(flatTracks, activeIdx, currentTime) {
  let pos = 0;
  for (let i = 0; i < activeIdx; i++) {
    const meta = metaCache.get(metaUrl(flatTracks[i].root, flatTracks[i].file));
    if (isFinite(meta?.duration)) pos += meta.duration;
  }
  return pos + (currentTime || 0);
}

function updateQueueTimeA() {
  if (!flatTracksA.length) { queueTimeA.textContent = ''; return; }
  const total = calcQueueDuration(flatTracksA);
  if (!total) { queueTimeA.textContent = ''; return; }
  const pos = calcQueuePosition(flatTracksA, trackIdxA, getCurrentTime('a'));
  queueTimeA.textContent = `${formatTime(pos)} of ${formatTime(total)}`;
}

function updateQueueTimeB() {
  if (!flatTracksB.length) { queueTimeB.textContent = ''; return; }
  const total = calcQueueDuration(flatTracksB);
  if (!total) { queueTimeB.textContent = ''; return; }
  const pos = calcQueuePosition(flatTracksB, trackIdxB, getCurrentTime('b'));
  queueTimeB.textContent = `${formatTime(pos)} of ${formatTime(total)}`;
}

// ─── Player A — Audiobook ─────────────────────────────────────────────────────

function buildFlatTracksA() {
  flatTracksA = [];
  queueA.forEach((item, qi) => {
    item.files.forEach(file => flatTracksA.push({ queueIdx: qi, root: item.root, file }));
  });
}

function buildTitle(meta, fallback) {
  if (meta?.artist && meta?.title) return `${meta.artist} — ${meta.title}`;
  if (meta?.title) return meta.title;
  return fallback;
}

function updateTitleA(autoStart = false) {
  if (!flatTracksA.length) {
    titleA.textContent = 'No audio queued';
    updateMarquee(titleA);  // clears any running animation; text too short to restart
    return;
  }
  const track = flatTracksA[trackIdxA];
  const meta = metaCache.get(metaUrl(track.root, track.file));
  titleA.textContent = buildTitle(meta, baseName(track.file));
  if (autoStart) updateMarquee(titleA);
  if (!meta) {
    prefetchMetadata(track.root, track.file).then(m => {
      if (flatTracksA[trackIdxA] === track) {
        titleA.textContent = buildTitle(m, baseName(track.file));
        // Restart only if already scrolling (needs remeasure); respect stopped state
        if (titleA.classList.contains('marquee-active')) updateMarquee(titleA);
      }
    });
  }
}

function updateTrackCountA() {
  trackCountA.textContent = flatTracksA.length
    ? `Track ${trackIdxA + 1} of ${flatTracksA.length}`
    : '';
}

async function addToQueueA(root, folder) {
  const { files } = await apiFetch(`/files?root=${encodeURIComponent(root)}&path=${encodeURIComponent(folder)}`);
  if (!files.length) return;
  queueA.push({ root, folder, files, name: folder.split('/').pop() });
  buildFlatTracksA();
  updateTitleA(true);
  updateTrackCountA();
  if (queuePanelMode === 'a') renderQueuePanel('a');
  if (!aBuffer && !aIsPlaying && !aStreamMode) playTrackA(0, false);
  saveNow();
}

function addSingleFileToQueueA(root, folder, filePath, displayName) {
  queueA.push({ root, folder, files: [filePath], name: displayName });
  buildFlatTracksA();
  updateTitleA(true);
  updateTrackCountA();
  if (queuePanelMode === 'a') renderQueuePanel('a');
  if (!aBuffer && !aIsPlaying && !aStreamMode) playTrackA(flatTracksA.length - 1, false);
  saveNow();
}

function clearQueueA() {
  if (aStreamMode) { audioA.pause(); audioA.removeAttribute('src'); aStreamMode = false; }
  if (aConcatBoundaryTimer) { clearTimeout(aConcatBoundaryTimer); aConcatBoundaryTimer = null; aConcatBoundaryTime = null; }
  queueA = []; flatTracksA = []; trackIdxA = 0;
  if (aSource) { aSource._manual = true; try { aSource.stop(); } catch(e) {} aSource = null; }
  aBuffer = null; aNextBuffer = null; aIsPlaying = false; aPauseOffset = null;
  aDuration = 0; aRestorePos = 0; ++aNextLoadToken;
  setPlayerButtons('a', 'idle');
  clearAlbumArt(artA, artAPh);
  updateTitleA();
  updateTrackCountA();
  queueTimeA.textContent = '';
  seekA.value = 0; updateSeekVisualA(0);
  if (queuePanelMode === 'a') renderQueuePanel('a');
  saveNow();
}

async function playTrackA(flatIdx, autoplay = true, trigger = 'play') {
  if (flatIdx < 0 || flatIdx >= flatTracksA.length) return;
  if (aStreamMode) { audioA.pause(); audioA.removeAttribute('src'); aStreamMode = false; }
  if (aSource) {
    aSource._manual = true;
    if (audioCtx && aIsPlaying) {
      const t = audioCtx.currentTime;
      gainAFade.gain.cancelScheduledValues(t);
      gainAFade.gain.setTargetAtTime(0, t, 0.003);
      aSource.stop(t + 0.015);
    } else { try { aSource.stop(); } catch(e) {} }
    aSource = null;
  }
  if (aConcatBoundaryTimer) { clearTimeout(aConcatBoundaryTimer); aConcatBoundaryTimer = null; aConcatBoundaryTime = null; }
  aIsPlaying = false; aPauseOffset = null; aBuffer = null; aNextBuffer = null; ++aNextLoadToken;
  trackIdxA = flatIdx;
  const { root, file } = flatTracksA[flatIdx];
  updateTitleA(true); updateTrackCountA();
  updateAlbumArt(artA, artAPh, root, file);
  refreshQueuePanelActive('a');
  updateMediaSession();
  try {
    const gRes = await fetch(gaplessUrl(root, file)).catch(() => null);
    const g    = gRes?.ok ? await gRes.json().catch(() => null) : null;
    if (g?.duration > 600) {
      aStreamMode = true; aDuration = g.duration;
      audioA.src = audioUrl(root, file);
      seekA.value = 0; updateSeekVisualA(0);
      if (autoplay) {
        initAudioContext(); await resumeWithFade();
        const now = audioCtx.currentTime;
        gainAStream.gain.cancelScheduledValues(now);
        gainAStream.gain.setValueAtTime(0, now);
        gainAStream.gain.linearRampToValueAtTime(1, now + 0.015);
        audioA.play().catch(e => console.warn('audioA.play:', e));
        aIsPlaying = true; aPauseOffset = null;
        setPlayerButtons('a', 'playing'); setPlaybackState('playing');
      }
      preloadNextBuffer('a');
      postLog({ event: 'stream_mode_start', deck: 'a', trackIdx: flatIdx, duration: g.duration });
      return;
    }
    const { buffer } = await fetchAndDecode('a', root, file, g);
    aBuffer = buffer; aDuration = buffer.duration;
    seekA.value = 0; updateSeekVisualA(0);
    if (autoplay) startSource('a', 0, true, trigger);
    preloadNextBuffer('a');
  } catch(e) {
    titleA.textContent = 'Load failed';
    postLog({ event: 'play_track_a_failed', flatIdx, error: e.message });
    console.warn('playTrackA failed:', e);
  }
}

function advanceA(trigger = 'auto') {
  if (!flatTracksA.length) return;
  if (trackIdxA >= flatTracksA.length - 1) {
    // End of A queue — stop both players per "A ends both" convention
    aIsPlaying = false; aSource = null;
    setPlayerButtons('a', 'idle');
    if (bIsPlaying) pauseSource('b');
    setPlaybackState('paused');
    saveNow();
    return;
  }
  const nextIdx = trackIdxA + 1;
  postLog({ event: 'advance_a', fromIdx: trackIdxA, nextIdx, hasNextBuffer: !!aNextBuffer, trigger, audioCtxNow: audioCtx?.currentTime });
  if (aNextBuffer) {
    aBuffer = aNextBuffer; aNextBuffer = null;
    trackIdxA = nextIdx;
    startSource('a', 0, true, trigger);
    updateTitleA(true); updateTrackCountA();
    const { root, file } = flatTracksA[trackIdxA];
    updateAlbumArt(artA, artAPh, root, file);
    refreshQueuePanelActive('a');
    updateMediaSession();
    preloadNextBuffer('a');
    saveNow();
  } else {
    trackIdxA = nextIdx;
    playTrackA(nextIdx, true, trigger).then(() => saveNow());
  }
}

function rewindA() {
  if (!flatTracksA.length) return;
  const ct = getCurrentTime('a');
  if (ct > 5) {
    seekTo('a', Math.max(0, ct - 30));
  } else if (trackIdxA > 0) {
    playTrackA(trackIdxA - 1, aIsPlaying || aStreamMode, 'prev');
  }
}

// ─── Player B — Music ─────────────────────────────────────────────────────────

function buildFlatTracksB() {
  flatTracksB = [];
  queueB.forEach((item, qi) => {
    item.files.forEach(file => flatTracksB.push({ queueIdx: qi, root: item.root, file }));
  });
}

function updateTitleB(autoStart = false) {
  if (!flatTracksB.length) {
    titleB.textContent = 'No audio queued';
    updateMarquee(titleB);  // clears any running animation; text too short to restart
    return;
  }
  const track = flatTracksB[trackIdxB];
  const meta = metaCache.get(metaUrl(track.root, track.file));
  titleB.textContent = buildTitle(meta, baseName(track.file));
  if (autoStart) updateMarquee(titleB);
  if (!meta) {
    prefetchMetadata(track.root, track.file).then(m => {
      if (flatTracksB[trackIdxB] === track) {
        titleB.textContent = buildTitle(m, baseName(track.file));
        if (titleB.classList.contains('marquee-active')) updateMarquee(titleB);
      }
    });
  }
}

// once=true: play one cycle then stop (auto-start). once=false: loop until tapped (tap-start).
function updateMarquee(titleEl, once = true) {
  titleEl.classList.remove('marquee-active', 'marquee-stopping');
  titleEl._marqueeStopping = false;
  titleEl._marqueeOnce = false;
  if (titleEl._marqueeIterHandler) {
    titleEl.removeEventListener('animationiteration', titleEl._marqueeIterHandler);
    titleEl._marqueeIterHandler = null;
  }
  titleEl.removeAttribute('data-text');
  requestAnimationFrame(() => {
    if (titleEl.scrollWidth - titleEl.offsetWidth <= 4) return;
    const textPx = titleEl.scrollWidth;
    titleEl.dataset.text = titleEl.textContent;
    titleEl.classList.add('marquee-active');
    const totalPx = titleEl.scrollWidth;
    const shiftPx = totalPx > textPx ? totalPx - textPx : textPx + 24;
    const durS = Math.max(5, shiftPx / 40).toFixed(1);
    titleEl.style.setProperty('--marquee-shift', `${shiftPx}px`);
    titleEl.style.setProperty('--marquee-duration', `${durS}s`);
    titleEl._marqueeOnce = once;
    function onIteration() {
      if (titleEl._marqueeOnce || titleEl._marqueeStopping) {
        titleEl.classList.remove('marquee-active', 'marquee-stopping');
        titleEl._marqueeStopping = false;
        titleEl._marqueeOnce = false;
        titleEl.removeEventListener('animationiteration', onIteration);
        titleEl._marqueeIterHandler = null;
      }
    }
    titleEl._marqueeIterHandler = onIteration;
    titleEl.addEventListener('animationiteration', onIteration);
  });
}

function toggleMarquee(titleEl) {
  if (!titleEl.classList.contains('marquee-active')) {
    // Stopped — start looping
    updateMarquee(titleEl, false);
  } else if (titleEl._marqueeOnce) {
    // Playing once — upgrade to loop seamlessly
    titleEl._marqueeOnce = false;
  } else if (titleEl._marqueeStopping) {
    // Cancel pending stop
    titleEl._marqueeStopping = false;
    titleEl.classList.remove('marquee-stopping');
  } else {
    // Looping — schedule stop at end of this cycle
    titleEl._marqueeStopping = true;
    titleEl.classList.add('marquee-stopping');
  }
}

function updateTrackCountB() {
  trackCountB.textContent = flatTracksB.length
    ? `Track ${trackIdxB + 1} of ${flatTracksB.length}`
    : '';
}

async function addToQueueB(root, folder) {
  const { files } = await apiFetch(`/files?root=${encodeURIComponent(root)}&path=${encodeURIComponent(folder)}`);
  if (!files.length) return;
  const wasEmpty = queueB.length === 0;
  queueB.push({ root, folder, files, name: folder.split('/').pop() });
  buildFlatTracksB();
  updateTitleB(true);
  updateTrackCountB();
  if (queuePanelMode === 'b') renderQueuePanel('b');
  if (wasEmpty) playTrackB(0, false);
  saveNow();
}

function addSingleFileToQueueB(root, folder, filePath, displayName) {
  const wasEmpty = queueB.length === 0;
  queueB.push({ root, folder, files: [filePath], name: displayName });
  buildFlatTracksB();
  updateTitleB(true);
  updateTrackCountB();
  if (queuePanelMode === 'b') renderQueuePanel('b');
  if (wasEmpty) playTrackB(flatTracksB.length - 1, false);
  saveNow();
}

function clearQueueB() {
  if (bStreamMode) { activeB.pause(); activeB.src = ''; bStreamMode = false; }
  if (bConcatBoundaryTimer) { clearTimeout(bConcatBoundaryTimer); bConcatBoundaryTimer = null; bConcatBoundaryTime = null; }
  queueB = []; flatTracksB = []; trackIdxB = 0;
  if (bSource) { bSource._manual = true; try { bSource.stop(); } catch(e) {} bSource = null; }
  bBuffer = null; bNextBuffer = null; bIsPlaying = false; bPauseOffset = null;
  bDuration = 0; bRestorePos = 0; ++bNextLoadToken;
  setPlayerButtons('b', 'idle');
  clearAlbumArt(artB, artBPh);
  updateTitleB();
  updateTrackCountB();
  queueTimeB.textContent = '';
  seekB.value = 0;
  updateSeekVisualB(0);
  if (queuePanelMode === 'b') renderQueuePanel('b');
  saveNow();
}

async function playTrackB(flatIdx, autoplay = true, trigger = 'play') {
  if (flatIdx < 0 || flatIdx >= flatTracksB.length) return;
  // Clean up existing playback in both modes
  if (bStreamMode) { activeB.pause(); activeB.src = ''; bStreamMode = false; }
  if (bSource) {
    bSource._manual = true;
    if (audioCtx && bIsPlaying) {
      const t = audioCtx.currentTime;
      gainBFade.gain.cancelScheduledValues(t);
      gainBFade.gain.setTargetAtTime(0, t, 0.003);
      bSource.stop(t + 0.015);
    } else {
      try { bSource.stop(); } catch(e) {}
    }
    bSource = null;
  }
  if (bConcatBoundaryTimer) { clearTimeout(bConcatBoundaryTimer); bConcatBoundaryTimer = null; bConcatBoundaryTime = null; }
  bIsPlaying = false; bPauseOffset = null; bBuffer = null; bNextBuffer = null; ++bNextLoadToken;
  trackIdxB = flatIdx;
  const { root, file } = flatTracksB[flatIdx];
  updateTitleB(true); updateTrackCountB();
  updateAlbumArt(artB, artBPh, root, file);
  refreshQueuePanelActive('b');
  try {
    // Check duration before downloading audio — tracks >10 min can OOM iOS during decode
    const gRes = await fetch(gaplessUrl(root, file)).catch(() => null);
    const g    = gRes?.ok ? await gRes.json().catch(() => null) : null;
    if (g?.duration > 600) {
      // Stream via <audio> element — already wired to gainNodeB, no decode needed
      bStreamMode = true;
      bDuration = g.duration;
      activeB.src = audioUrl(root, file);
      seekB.value = 0; updateSeekVisualB(0);
      if (autoplay) {
        initAudioContext(); await resumeWithFade();
        const now = audioCtx.currentTime;
        gainBStream.gain.cancelScheduledValues(now);
        gainBStream.gain.setValueAtTime(0, now);
        gainBStream.gain.linearRampToValueAtTime(1, now + 0.015);
        activeB.play().catch(e => console.warn('activeB.play:', e));
        bIsPlaying = true; bPauseOffset = null;
        setPlayerButtons('b', 'playing');
        setPlaybackState('playing');
      }
      preloadNextBuffer('b');
      postLog({ event: 'stream_mode_start', deck: 'b', trackIdx: flatIdx, duration: g.duration });
      return;
    }
    // Normal path: decode to AudioBuffer for gapless support
    const { buffer } = await fetchAndDecode('b', root, file, g);
    bBuffer = buffer; bDuration = buffer.duration;
    seekB.value = 0; updateSeekVisualB(0);
    if (autoplay) startSource('b', 0, true, trigger);
    preloadNextBuffer('b');
  } catch(e) {
    titleB.textContent = 'Load failed';
    postLog({ event: 'play_track_b_failed', flatIdx, error: e.message });
    console.warn('playTrackB failed:', e);
  }
}

function advanceB(trigger = 'auto') {
  if (!flatTracksB.length) return;
  const nextIdx = (trackIdxB + 1) % flatTracksB.length;
  postLog({ event: 'advance_b', fromIdx: trackIdxB, nextIdx, hasNextBuffer: !!bNextBuffer, trigger, audioCtxNow: audioCtx?.currentTime });
  if (bNextBuffer) {
    bBuffer = bNextBuffer;
    bNextBuffer = null;
    trackIdxB = nextIdx;
    startSource('b', 0, true, trigger);
    updateTitleB(true);
    updateTrackCountB();
    const { root, file } = flatTracksB[trackIdxB];
    updateAlbumArt(artB, artBPh, root, file);
    refreshQueuePanelActive('b');
    preloadNextBuffer('b');
    saveNow();
  } else {
    trackIdxB = nextIdx;
    playTrackB(nextIdx, true, trigger).then(() => saveNow());
  }
}

// ─── Pre-buffer ───────────────────────────────────────────────────────────────


// ─── Queue panel ──────────────────────────────────────────────────────────────

let queuePanelMode = null;
let panelRenderKey = 0;

let sheetFocus = 'browser';

function nudgePanel(el, offsetPx, durationMs = 80) {
  el.style.transition = 'transform 0ms';
  el.style.transform = `translateX(${offsetPx}px)`;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    el.style.transition = `transform ${durationMs}ms ease-out`;
    el.style.transform = 'translateX(0)';
    setTimeout(() => { el.style.transition = ''; el.style.transform = ''; }, durationMs + 10);
  }));
}

function updateClearButton() {
  const q = queuePanelMode === 'a' ? queueA : queueB;
  btnSheetClear.disabled = !q || q.length === 0;
}

function setSheetFocus(panel) {
  const prev = sheetFocus;
  sheetFocus = panel;
  overlaySheet.classList.toggle('focus-browser', panel === 'browser');
  overlaySheet.classList.toggle('focus-queue', panel === 'queue');
  updateClearButton();
  updateSheetAddButton();
  if (prev !== panel && overlaySheet.classList.contains('open')) {
    if (panel === 'browser') nudgePanel(panelBrowser, 5);
    else nudgePanel(panelQueue, -5, 130);
  }
}

function updateSheetAddButton() {
  btnSheetAdd.disabled = sheetFocus !== 'browser' || browseCurrent.root === null;
}

function openQueuePanel(mode) {
  queuePanelMode = mode;
  const n = mode === 'a' ? '1' : '2';
  qpTitle.innerHTML = `Queue <span class="deck-num"> ${n}</span>`;
  renderQueuePanel(mode);
  browseMode = mode === 'a' ? 'deck-1' : 'deck-2';
  browseStack = [];
  browseCurrent = { root: null, path: '' };
  setSheetFocus('browser');
  overlaySheet.classList.add('open');
  renderBrowser();
}

function closeQueuePanel() {
  const mode = queuePanelMode;
  overlaySheet.classList.remove('open');
  queuePanelMode = null;
  // Cue track 0 if the deck was cleared (player idle) but now has new content
  if (mode === 'a' && flatTracksA.length && !aBuffer && !aIsPlaying && !aStreamMode) {
    playTrackA(0, false);
  } else if (mode === 'b' && flatTracksB.length && !bBuffer && !bIsPlaying && !bStreamMode) {
    playTrackB(0, false);
  }
}

function renderQueuePanel(mode) {
  panelRenderKey++;
  const myKey = panelRenderKey;

  const queue      = mode === 'a' ? queueA : queueB;
  const flatTracks = mode === 'a' ? flatTracksA : flatTracksB;
  const activeIdx  = mode === 'a' ? trackIdxA : trackIdxB;

  qpItems.innerHTML = '';
  qpItems.onclick = null;
  qpItems.classList.remove('qp-items-empty');
  qpSummary.classList.remove('hidden');

  if (!flatTracks.length) {
    qpItems.innerHTML = '<div class="queue-empty">Nothing queued.<br>Browse the Library to load.</div>';
    qpItems.classList.add('qp-items-empty');
    qpSummary.classList.add('hidden');
    updateClearButton();
    setTimeout(() => { if (sheetFocus === 'queue') setSheetFocus('browser'); }, 80);
    qpCount.textContent = '';
    qpTotalDur.textContent = '';
    return;
  }
  updateClearButton();

  const durArray = new Array(flatTracks.length).fill(NaN);
  let flatOffset = 0;

  qpCount.textContent = `${flatTracks.length} track${flatTracks.length !== 1 ? 's' : ''}`;
  qpTotalDur.textContent = '—';

  queue.forEach(album => {
    const albumFlatOffset = flatOffset; // capture before async callbacks can see mutated value

    const sectionHdr = document.createElement('div');
    sectionHdr.className = 'track-item section-header';
    sectionHdr.textContent = album.name;
    qpItems.appendChild(sectionHdr);

    const filenames  = album.files.map(f => baseName(f));
    const shortened  = smartShorten(filenames);
    const albumMetas = new Array(album.files.length).fill(null);

    album.files.forEach((file, localIdx) => {
      const flatIdx  = flatOffset + localIdx;
      const isActive = flatIdx === activeIdx;

      const el = document.createElement('div');
      el.className = 'track-item' + (isActive ? ' active' : '');
      el.dataset.trackIdx = flatIdx;
      el.dataset.localIdx = localIdx;

      const playEl = document.createElement('span');
      playEl.className = 'track-play';
      playEl.textContent = '▶';

      const numEl = document.createElement('span');
      numEl.className = isActive ? 'track-num playing' : 'track-num';
      numEl.textContent = localIdx + 1;

      const infoEl  = document.createElement('div');
      infoEl.className = 'track-info';
      const titleEl = document.createElement('span');
      titleEl.className = 'track-title';
      titleEl.textContent = shortened[localIdx];
      const artistEl = document.createElement('span');
      artistEl.className = 'track-artist';
      infoEl.append(titleEl, artistEl);

      const durEl = document.createElement('span');
      durEl.className = 'track-dur';
      durEl.textContent = '—';

      el.append(playEl, numEl, infoEl, durEl);
      el.addEventListener('click', () => {
        if (!queueWasFocusedAtPointerDown) return;
        initAudioContext();
        const play = mode === 'a'
          ? () => resumeWithFade().then(() => playTrackA(flatIdx))
          : () => resumeWithFade().then(() => playTrackB(flatIdx, true, 'queue_tap'));
        play();
      });
      qpItems.appendChild(el);

      // Pre-populate synchronously from warm cache so durations show immediately on re-open
      const warm = metaCache.get(metaUrl(album.root, file));
      if (warm) {
        albumMetas[localIdx] = warm;
        if (warm.title)  titleEl.textContent = warm.title;
        if (warm.trackNo) numEl.textContent = warm.trackNo;
        if (warm.artist) artistEl.textContent = warm.artist;
        if (isFinite(warm.duration)) {
          durEl.textContent = formatTime(warm.duration);
          durArray[flatIdx] = warm.duration;
        }
      }

      prefetchMetadata(album.root, file).then(meta => {
        if (panelRenderKey !== myKey) return;
        albumMetas[localIdx] = meta;

        if (meta.title)  titleEl.textContent = meta.title;
        if (meta.trackNo) numEl.textContent = meta.trackNo;
        if (meta.artist) artistEl.textContent = meta.artist;

        if (isFinite(meta.duration)) {
          durEl.textContent = formatTime(meta.duration);
          durArray[flatIdx] = meta.duration;
        }

        const knownTotal = durArray.reduce((s, x) => s + (isFinite(x) ? x : 0), 0);
        if (knownTotal > 0) {
          qpTotalDur.textContent = formatTime(knownTotal);
          if (mode === 'a') updateQueueTimeA(); else updateQueueTimeB();
        }

        if (albumMetas.every(m => m !== null)) {
          const artists    = albumMetas.map(m => m.artist).filter(Boolean);
          const sectionArt = (artists.length > 0 && new Set(artists).size === 1) ? artists[0] : null;
          const albumName  = albumMetas.find(m => m.album)?.album || album.name;
          sectionHdr.textContent = sectionArt ? `${sectionArt} - ${albumName}` : albumName;

          albumMetas.forEach((m, i) => {
            const trackEl = qpItems.querySelector(`[data-track-idx="${albumFlatOffset + i}"]`);
            if (!trackEl) return;
            const aEl = trackEl.querySelector('.track-artist');
            if (aEl) aEl.textContent = sectionArt ? '' : (m.artist || '');
          });
        }
      }).catch(e => console.warn('queue panel metadata error:', album.root, file, e));
    });

    flatOffset += album.files.length;
  });

  // Recompute total from anything pre-populated synchronously from warm cache
  const warmTotal = durArray.reduce((s, x) => s + (isFinite(x) ? x : 0), 0);
  if (warmTotal > 0) {
    qpTotalDur.textContent = formatTime(warmTotal);
    if (mode === 'a') updateQueueTimeA(); else updateQueueTimeB();
  }

  const activeEl = qpItems.querySelector('.active');
  if (activeEl) activeEl.scrollIntoView({ block: 'center' });
}

function refreshQueuePanelActive(mode) {
  if (queuePanelMode !== mode) return;
  const flatTracks = mode === 'a' ? flatTracksA : flatTracksB;
  const activeIdx  = mode === 'a' ? trackIdxA : trackIdxB;

  qpItems.querySelectorAll('[data-track-idx]').forEach(el => {
    const flatIdx  = parseInt(el.dataset.trackIdx);
    const localIdx = parseInt(el.dataset.localIdx);
    const isActive = flatIdx === activeIdx;
    el.classList.toggle('active', isActive);
    const numEl = el.querySelector('.track-num');
    if (!numEl) return;
    if (isActive) {
      numEl.classList.add('playing');
    } else {
      numEl.classList.remove('playing');
      const track  = flatTracks[flatIdx];
      const cached = track ? metaCache.get(metaUrl(track.root, track.file)) : null;
      numEl.textContent = cached?.trackNo || (localIdx + 1);
    }
  });

  qpCount.textContent = flatTracks.length ? `${flatTracks.length} track${flatTracks.length !== 1 ? 's' : ''}` : '';
}

btnQueueA.addEventListener('click', () => openQueuePanel('a'));
btnQueueB.addEventListener('click', () => openQueuePanel('b'));

titleA.parentElement.addEventListener('click', () => toggleMarquee(titleA));
titleB.parentElement.addEventListener('click', () => toggleMarquee(titleB));

btnSheetClose.addEventListener('click', closeQueuePanel);
btnSheetClear.addEventListener('click', () => {
  if (queuePanelMode === 'a') clearQueueA(); else clearQueueB();
  browserItems.querySelectorAll('.browser-item.is-loaded').forEach(el => el.classList.remove('is-loaded'));
});
btnSheetAdd.addEventListener('click', async () => {
  const { root, path } = browseCurrent;
  if (!root) return;
  if (queuePanelMode === 'a') await addToQueueA(root, path);
  else await addToQueueB(root, path);
  renderQueuePanel(queuePanelMode);
  if (browseStack.length) browserGoUp();
  else renderBrowser();
});

btnBrowserUp.addEventListener('click', browserGoUp);

let queueWasFocusedAtPointerDown = false;
document.getElementById('panel-queue').addEventListener('pointerdown', () => {
  queueWasFocusedAtPointerDown = (sheetFocus === 'queue');
  setSheetFocus('queue');
});
document.getElementById('panel-browser').addEventListener('pointerdown', () => setSheetFocus('browser'));

qpItems.addEventListener('click', () => {
  if (qpItems.classList.contains('qp-items-empty') && queueWasFocusedAtPointerDown) setSheetFocus('browser');
});

// ─── Player A event listeners ─────────────────────────────────────────────────

// Stream mode only — fires when a long track ends naturally via <audio> element
audioA.addEventListener('ended', () => {
  if (!aStreamMode) return;
  aIsPlaying = false;
  advanceA();
});

// Progress polling — AudioBufferSourceNode has no timeupdate event
setInterval(() => {
  if (!aIsPlaying || !aDuration || seekingA) return;
  const ct = getCurrentTime('a');
  seekA.value = (ct / aDuration) * 100;
  updateSeekVisualA(ct / aDuration);
  updateQueueTimeA();
  scheduleSave();
}, 250);

btnAPlay.addEventListener('click', async () => {
  postLog({ event: 'btn_click', btn: 'a-play', aIsPlaying, aBuffer: !!aBuffer, aStreamMode, flatLen: flatTracksA.length, ctxState: audioCtx?.state });
  if (!flatTracksA.length || aIsPlaying) return;
  initAudioContext(); await resumeWithFade();
  if (aStreamMode) {
    const now = audioCtx.currentTime;
    gainAStream.gain.cancelScheduledValues(now);
    gainAStream.gain.setValueAtTime(0, now);
    gainAStream.gain.linearRampToValueAtTime(1, now + 0.015);
    audioA.play().catch(e => console.warn('audioA.play:', e));
    aIsPlaying = true; aPauseOffset = null;
    setPlayerButtons('a', 'playing'); setPlaybackState('playing');
  } else if (aBuffer) {
    startSource('a', aPauseOffset ?? 0, true, 'play');
  } else if (flatTracksA.length) {
    const pos = aRestorePos; aRestorePos = 0;
    await playTrackA(trackIdxA, true, 'play');
    if (aStreamMode && pos > 0) {
      audioA.addEventListener('canplay', () => { audioA.currentTime = pos; }, { once: true });
    }
  }
});
btnAPause.addEventListener('click', async () => {
  postLog({ event: 'btn_click', btn: 'a-pause', aIsPlaying, aBuffer: !!aBuffer, ctxState: audioCtx?.state });
  if (!flatTracksA.length) return;
  if (aIsPlaying) {
    pauseSource('a');
  } else if (aBuffer || aStreamMode) {
    initAudioContext(); await resumeWithFade();
    if (aStreamMode) {
      const now = audioCtx.currentTime;
      gainAStream.gain.cancelScheduledValues(now);
      gainAStream.gain.setValueAtTime(0, now);
      gainAStream.gain.linearRampToValueAtTime(1, now + 0.015);
      audioA.play().catch(e => console.warn('audioA.play:', e));
      aIsPlaying = true; aPauseOffset = null;
      setPlayerButtons('a', 'playing'); setPlaybackState('playing');
    } else {
      startSource('a', aPauseOffset ?? 0, true, 'resume');
    }
  }
});
btnAStop.addEventListener('click', () => {
  postLog({ event: 'btn_click', btn: 'a-stop', aIsPlaying, ctxState: audioCtx?.state });
  if (aIsPlaying) pauseSource('a');
  setPlayerButtons('a', 'idle');
});
btnAPrev.addEventListener('click', () => {
  postLog({ event: 'btn_click', btn: 'a-prev', trackIdxA, aIsPlaying, ctxState: audioCtx?.state });
  rewindA();
});
btnANext.addEventListener('click', () => {
  postLog({ event: 'btn_click', btn: 'a-next', trackIdxA, aIsPlaying, ctxState: audioCtx?.state });
  advanceA('next');
});
btnARev.addEventListener('click', () => {
  postLog({ event: 'btn_click', btn: 'a-rev', aIsPlaying, aStreamMode, ctxState: audioCtx?.state });
  if (!aDuration) return;
  seekTo('a', Math.max(0, getCurrentTime('a') - 30));
});
btnACue.addEventListener('click', () => {
  postLog({ event: 'btn_click', btn: 'a-cue', aIsPlaying, aStreamMode, ctxState: audioCtx?.state });
  if (!aDuration) return;
  seekTo('a', Math.min(aDuration - 0.5, getCurrentTime('a') + 30));
});

function seekTo(deck, newPos) {
  const dk = getDeck(deck);
  const updateVis = (pos) => {
    if (!dk.dur) return;
    dk.seeker.value = (pos / dk.dur) * 100;
    if (deck === 'a') updateSeekVisualA(pos / dk.dur); else updateSeekVisualB(pos / dk.dur);
  };
  if (dk.stream) {
    if (dk.playing && audioCtx) {
      const now = audioCtx.currentTime;
      dk.gStream.gain.cancelScheduledValues(now);
      dk.gStream.gain.setTargetAtTime(0, now, 0.003);
      setTimeout(() => {
        if (!dk.stream || !dk.playing) return;
        dk.stEl.currentTime = newPos;
        updateVis(newPos);
        const t = audioCtx.currentTime;
        dk.gStream.gain.cancelScheduledValues(t);
        dk.gStream.gain.setValueAtTime(0, t);
        dk.gStream.gain.linearRampToValueAtTime(1, t + 0.015);
      }, 20);
    } else {
      dk.stEl.currentTime = newPos; dk.po = newPos; updateVis(newPos);
    }
    postLog({ event: 'seek', deck, position: newPos, wasPlaying: dk.playing,
              technique: dk.playing ? 'stream_fade_seek' : 'stream_seek_paused' });
    return;
  }
  if (dk.playing) {
    startSource(deck, newPos, true, 'seek');
  } else {
    dk.po = newPos; updateVis(newPos);
    postLog({ event: 'seek', deck, position: newPos, wasPlaying: false, technique: 'position_update_only' });
  }
}
btnBRev.addEventListener('click', () => {
  postLog({ event: 'btn_click', btn: 'b-rev', bIsPlaying, bStreamMode, ctxState: audioCtx?.state });
  if (!bDuration) return;
  seekTo('b', Math.max(0, getCurrentTime('b') - 30));
});
btnBCue.addEventListener('click', () => {
  postLog({ event: 'btn_click', btn: 'b-cue', bIsPlaying, bStreamMode, ctxState: audioCtx?.state });
  if (!bDuration) return;
  seekTo('b', Math.min(bDuration - 0.5, getCurrentTime('b') + 30));
});

// Small knob rotation — SVG transform attribute (rotate(angle, cx, cy)) instead of CSS transforms.
// CSS transforms on filtered SVG elements with mix-blend-mode are composited into a bitmap on
// iOS Safari before the transform is applied, making transform-origin unreliable.
// rotate(angle, 52, 48) is unambiguous: (52, 48) is the knob circle center in the 104×104 viewBox.
(function () {
  function easeOutCubic(t)  { return 1 - Math.pow(1 - t, 3); }
  function easeOutQuint(t)  { return 1 - Math.pow(1 - t, 5); }

  const knobState = new WeakMap();

  function animateKnob(btn, toAngle, duration, easingFn) {
    const state = knobState.get(btn);
    if (state.rafId) cancelAnimationFrame(state.rafId);
    const fromAngle = state.angle;
    const startTime = performance.now();
    const noiseEl = btn.querySelector('.knob-noise');
    const textEl  = btn.querySelector('.knob-label-text');

    function frame(now) {
      const t = Math.min((now - startTime) / duration, 1);
      const angle = fromAngle + (toAngle - fromAngle) * easingFn(t);
      const xform = `rotate(${angle.toFixed(3)}, 52, 48)`;
      noiseEl.setAttribute('transform', xform);
      textEl.setAttribute('transform',  xform);
      state.angle = angle;
      state.rafId = t < 1 ? requestAnimationFrame(frame) : null;
    }
    state.rafId = requestAnimationFrame(frame);
  }

  [btnARev, btnACue, btnBRev, btnBCue].forEach(btn => {
    const target = btn.classList.contains('knob-rev') ? -75 : 75;
    knobState.set(btn, { angle: 0, rafId: null });

    btn.addEventListener('pointerdown', () => {
      btn.classList.add('knob-pressed');
      animateKnob(btn, target, 140, easeOutCubic);
    });
    btn.addEventListener('pointerup', () => {
      btn.classList.remove('knob-pressed');
      animateKnob(btn, 0, 1100, easeOutQuint);
    });
    btn.addEventListener('pointercancel', () => {
      btn.classList.remove('knob-pressed');
      animateKnob(btn, 0, 1100, easeOutQuint);
    });
  });
}());

// Physical tap animation for all deck + overlay buttons (press 60ms, return eases via CSS)
document.querySelectorAll('.dcd-btn, .overlay-btn').forEach(btn => {
  btn.addEventListener('pointerdown',   () => { if (!btn.disabled) btn.classList.add('btn-tapping'); });
  btn.addEventListener('pointerup',     () => btn.classList.remove('btn-tapping'));
  btn.addEventListener('pointercancel', () => btn.classList.remove('btn-tapping'));
});

seekA.addEventListener('input', () => {
  seekingA = true;
  const frac = seekA.value / 100;
  updateSeekVisualA(frac);
  if (aDuration) aPauseOffset = frac * aDuration;
});
seekA.addEventListener('change', () => {
  seekingA = false;
  const pos = (seekA.value / 100) * (aDuration || 0);
  postLog({ event: 'btn_click', btn: 'a-seek', position: pos, aIsPlaying, ctxState: audioCtx?.state });
  seekTo('a', pos);
  saveNow();
});

// ─── Player B event listeners ─────────────────────────────────────────────────

// Natural end of a streaming (long) track — advance to next track
audioB.addEventListener('ended', () => {
  if (!bStreamMode) return;
  bIsPlaying = false;
  advanceB();
});

// Progress polling — AudioBufferSourceNode has no timeupdate event
setInterval(() => {
  if (!bIsPlaying || !bDuration || seekingB) return;
  const ct = getCurrentTime('b');
  seekB.value = (ct / bDuration) * 100;
  updateSeekVisualB(ct / bDuration);
  updateQueueTimeB();
  scheduleSave();
}, 250);

btnBPlay.addEventListener('click', async () => {
  postLog({ event: 'btn_click', btn: 'b-play', bIsPlaying, bBuffer: !!bBuffer, bStreamMode, flatLen: flatTracksB.length, ctxState: audioCtx?.state });
  if (!flatTracksB.length || bIsPlaying) return;
  initAudioContext(); await resumeWithFade();
  if (bStreamMode) {
    // Resume a streaming (long) track
    const now = audioCtx.currentTime;
    gainBStream.gain.cancelScheduledValues(now);
    gainBStream.gain.setValueAtTime(0, now);
    gainBStream.gain.linearRampToValueAtTime(1, now + 0.015);
    activeB.play().catch(e => console.warn('activeB.play:', e));
    bIsPlaying = true; bPauseOffset = null;
    setPlayerButtons('b', 'playing'); setPlaybackState('playing');
  } else if (bBuffer) {
    startSource('b', bPauseOffset ?? 0, true, 'play');
  } else if (flatTracksB.length) {
    const pos = bRestorePos; bRestorePos = 0;
    await playTrackB(trackIdxB, true, 'play');
    // For stream mode, restore position after element loads
    if (bStreamMode && pos > 0) {
      activeB.addEventListener('canplay', () => { activeB.currentTime = pos; }, { once: true });
    }
  }
});
btnBPause.addEventListener('click', async () => {
  postLog({ event: 'btn_click', btn: 'b-pause', bIsPlaying, bBuffer: !!bBuffer, ctxState: audioCtx?.state });
  if (!flatTracksB.length) return;
  if (bIsPlaying) {
    pauseSource('b');
  } else if (bBuffer) {
    initAudioContext(); await resumeWithFade();
    startSource('b', bPauseOffset ?? 0, true, 'resume');
  }
});
btnBStop.addEventListener('click', () => {
  postLog({ event: 'btn_click', btn: 'b-stop', bIsPlaying, ctxState: audioCtx?.state });
  if (bIsPlaying) pauseSource('b');
  setPlayerButtons('b', 'idle');
});
btnBPrev.addEventListener('click', () => {
  postLog({ event: 'btn_click', btn: 'b-prev', trackIdxB, bIsPlaying, ctxState: audioCtx?.state });
  if (trackIdxB > 0) playTrackB(trackIdxB - 1, bIsPlaying, 'prev');
});
btnBNext.addEventListener('click', () => {
  postLog({ event: 'btn_click', btn: 'b-next', trackIdxB, bIsPlaying, bNextBuffer: !!bNextBuffer, ctxState: audioCtx?.state });
  advanceB('next');
});

seekB.addEventListener('input', () => {
  seekingB = true;
  const frac = seekB.value / 100;
  updateSeekVisualB(frac);
  if (bDuration) bPauseOffset = frac * bDuration;
});
seekB.addEventListener('change', () => {
  seekingB = false;
  const pos = (seekB.value / 100) * (bDuration || 0);
  postLog({ event: 'btn_click', btn: 'b-seek', position: pos, bIsPlaying, ctxState: audioCtx?.state });
  seekTo('b', pos);
  saveNow();
});

// ─── iOS lock/unlock ──────────────────────────────────────────────────────────

document.addEventListener('visibilitychange', async () => {
  postLog({ event: 'visibility_change', visibilityState: document.visibilityState,
            resumeA, resumeB, aBuffer: !!aBuffer, bBuffer: !!bBuffer, aPauseOffset, bPauseOffset, ctxState: audioCtx?.state });
  if (document.visibilityState === 'visible' && audioCtx) {
    await resumeWithFade();
    setTimeout(() => {
      if (resumeA) {
        if (aStreamMode) {
          const now = audioCtx.currentTime;
          gainAStream.gain.cancelScheduledValues(now);
          gainAStream.gain.setValueAtTime(0, now);
          gainAStream.gain.linearRampToValueAtTime(1, now + 0.015);
          audioA.play().catch(e => console.warn('audioA.play:', e));
          aIsPlaying = true; aPauseOffset = null;
          setPlayerButtons('a', 'playing');
        } else if (aBuffer) {
          startSource('a', aPauseOffset ?? 0, true, 'visibility');
        }
      }
      if (resumeB) {
        if (bStreamMode) {
          const now = audioCtx.currentTime;
          gainBStream.gain.cancelScheduledValues(now);
          gainBStream.gain.setValueAtTime(0, now);
          gainBStream.gain.linearRampToValueAtTime(1, now + 0.015);
          activeB.play().catch(e => console.warn('activeB.play:', e));
          bIsPlaying = true; bPauseOffset = null;
          setPlayerButtons('b', 'playing');
        } else if (bBuffer) {
          startSource('b', bPauseOffset ?? 0, true, 'visibility');
        }
      }
      resumeA = false; resumeB = false;
    }, 100);
  }
});

// ─── Browser panel ────────────────────────────────────────────────────────────

let browseMode    = 'deck-1';
let browseCurrent = { root: null, path: '' };
let browseStack   = [];

function browserGoUp() {
  if (browseStack.length) {
    browseCurrent = browseStack.pop();
    renderBrowser();
  }
}

function isFolderInQueue(root, folderPath) {
  const q = queuePanelMode === 'a' ? queueA : queueB;
  return q.some(item => item.root === root && item.folder === folderPath);
}

async function renderBrowser() {
  browserItems.innerHTML = '<div class="browser-status">Loading…</div>';
  btnBrowserUp.classList.toggle('visible', browseStack.length > 0);
  updateSheetAddButton();

  if (browseCurrent.root === null) {
    const roots = await apiFetch('/roots');
    browserCrumb.textContent = 'Library';
    browserItems.innerHTML = '';
    roots.forEach(r => {
      browserItems.appendChild(makeBrowserItem('📁', r.name, false, false, () => {
        browseStack.push({ ...browseCurrent });
        browseCurrent = { root: r.name, path: '' };
        renderBrowser();
      }));
    });
  } else {
    const data = await apiFetch(
      `/browse?root=${encodeURIComponent(browseCurrent.root)}&path=${encodeURIComponent(browseCurrent.path)}`
    );
    const parts = [browseCurrent.root, ...browseCurrent.path.split('/').filter(Boolean)];
    browserCrumb.textContent = parts[parts.length - 1] || browseCurrent.root;
    browserItems.innerHTML = '';

    data.folders.forEach(name => {
      const folderPath = browseCurrent.path ? `${browseCurrent.path}/${name}` : name;
      const loaded = isFolderInQueue(browseCurrent.root, folderPath);
      browserItems.appendChild(makeBrowserItem('📁', name, false, loaded, () => {
        browseStack.push({ ...browseCurrent });
        browseCurrent = { root: browseCurrent.root, path: folderPath };
        renderBrowser();
      }));
    });

    data.files.forEach(name => {
      const filePath = browseCurrent.path ? `${browseCurrent.path}/${name}` : name;
      browserItems.appendChild(makeBrowserItem('♪', baseName(name), true, false, () => {
        const displayName = baseName(name);
        if (queuePanelMode === 'a') addSingleFileToQueueA(browseCurrent.root, browseCurrent.path, filePath, displayName);
        else addSingleFileToQueueB(browseCurrent.root, browseCurrent.path, filePath, displayName);
      }));
    });
  }

  btnBrowserUp.classList.toggle('visible', browseStack.length > 0);
  updateSheetAddButton();
}

function makeBrowserItem(icon, name, isFile, isLoaded, onClick) {
  const el = document.createElement('div');
  el.className = 'browser-item ' + (isFile ? 'is-file' : 'is-folder');
  if (isLoaded) el.classList.add('is-loaded');

  const iconEl = document.createElement('span');
  iconEl.className = 'browser-item-icon';
  iconEl.textContent = icon;

  const nameEl = document.createElement('span');
  nameEl.className = 'browser-item-name';
  nameEl.textContent = name;

  el.append(iconEl, nameEl);

  if (!isFile) {
    const chevronEl = document.createElement('span');
    chevronEl.className = 'browser-item-chevron';
    chevronEl.textContent = '›';
    el.appendChild(chevronEl);
  }

  if (onClick) el.addEventListener('click', onClick);
  return el;
}

// ─── Media Session ────────────────────────────────────────────────────────────

function updateMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const track  = flatTracksA.length ? flatTracksA[trackIdxA] : null;
  const meta   = track ? metaCache.get(metaUrl(track.root, track.file)) : null;
  const title  = meta?.title  || (track ? baseName(track.file) : 'Dual Source Audio');
  const artist = meta?.artist || (track ? queueA[track.queueIdx].name : '');
  navigator.mediaSession.metadata = new MediaMetadata({ title, artist, album: meta?.album || 'Dual Source Audio' });
  if (track && !meta) prefetchMetadata(track.root, track.file).then(m => { if (m?.title) updateMediaSession(); });

  navigator.mediaSession.setActionHandler('play', async () => {
    postLog({ event: 'mediasession_play', resumeA, resumeB, aBuffer: !!aBuffer, bBuffer: !!bBuffer, aPauseOffset, bPauseOffset, ctxState: audioCtx?.state });
    await resumeWithFade();
    if (resumeA) {
      if (aStreamMode) {
        const now = audioCtx.currentTime;
        gainAStream.gain.cancelScheduledValues(now);
        gainAStream.gain.setValueAtTime(0, now);
        gainAStream.gain.linearRampToValueAtTime(1, now + 0.015);
        audioA.play().catch(e => console.warn('audioA.play:', e));
        aIsPlaying = true; aPauseOffset = null;
        setPlayerButtons('a', 'playing');
      } else if (aBuffer) {
        startSource('a', aPauseOffset ?? 0, true, 'mediasession');
      }
    }
    if (resumeB) {
      if (bStreamMode) {
        const now = audioCtx.currentTime;
        gainBStream.gain.cancelScheduledValues(now);
        gainBStream.gain.setValueAtTime(0, now);
        gainBStream.gain.linearRampToValueAtTime(1, now + 0.015);
        activeB.play().catch(e => console.warn('activeB.play:', e));
        bIsPlaying = true; bPauseOffset = null;
        setPlayerButtons('b', 'playing');
      } else if (bBuffer) {
        startSource('b', bPauseOffset ?? 0, true, 'mediasession');
      }
    }
    if (!resumeA && !resumeB && flatTracksA.length) {
      // Lock screen play with no paused state — start A
      if (aBuffer) startSource('a', aPauseOffset ?? 0, true, 'mediasession');
      else playTrackA(trackIdxA, true, 'mediasession');
    }
    resumeA = false; resumeB = false;
    setPlaybackState('playing');
  });
  navigator.mediaSession.setActionHandler('pause', () => {
    postLog({ event: 'mediasession_pause', aIsPlaying, bIsPlaying, ctxState: audioCtx?.state });
    if (aIsPlaying) pauseSource('a');
    if (bIsPlaying) pauseSource('b');
    resumeA = false; resumeB = false;
    setPlaybackState('paused');
  });
  navigator.mediaSession.setActionHandler('nexttrack', advanceA);
  navigator.mediaSession.setActionHandler('previoustrack', rewindA);
}

// ─── State persistence ────────────────────────────────────────────────────────

let saveTimer = null;
let lastSaved = 0;

function scheduleSave() {
  if (saveTimer) return;
  const elapsed = Date.now() - lastSaved;
  if (elapsed >= 5000) {
    saveNow();
  } else {
    saveTimer = setTimeout(() => { saveTimer = null; saveNow(); }, 5000 - elapsed);
  }
}

function saveNow() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  lastSaved = Date.now();
  const state = {
    mixBalance,
    playerA: {
      queue:      queueA.map(q => ({ root: q.root, folder: q.folder })),
      trackIndex: trackIdxA,
      position:   getCurrentTime('a'),
    },
    playerB: {
      queue:      queueB.map(q => ({ root: q.root, folder: q.folder })),
      trackIndex: trackIdxB,
      position:   getCurrentTime('b'),
    },
  };
  fetch('/state', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(state),
  }).catch(() => {});
}

async function restoreState() {
  try {
    const s = await apiFetch('/state');

    if (typeof s.mixBalance === 'number') {
      mixBalance = Math.max(-1, Math.min(1, s.mixBalance));
      updateKnobPointer(mixBalance);
    }

    const playerAQueue = s.playerA?.queue
      ?? (s.playerA?.root ? [{ root: s.playerA.root, folder: s.playerA.folder }] : null);

    if (playerAQueue?.length) {
      for (const item of playerAQueue) {
        const { files } = await apiFetch(
          `/files?root=${encodeURIComponent(item.root)}&path=${encodeURIComponent(item.folder)}`
        );
        if (files.length) queueA.push({ root: item.root, folder: item.folder, files, name: item.folder.split('/').pop() });
      }
      if (queueA.length) {
        buildFlatTracksA();
        trackIdxA = Math.min(s.playerA.trackIndex || 0, flatTracksA.length - 1);
        aRestorePos = s.playerA.position || 0;
        updateTitleA(true);
        updateTrackCountA();
        const { root, file } = flatTracksA[trackIdxA];
        updateAlbumArt(artA, artAPh, root, file);
        flatTracksA.forEach(t => prefetchMetadata(t.root, t.file).then(() => updateQueueTimeA()));
        // Buffer decoded lazily on first play (AudioContext may not exist yet at restore time)
      }
    }

    if (s.playerB?.queue?.length) {
      for (const item of s.playerB.queue) {
        const { files } = await apiFetch(
          `/files?root=${encodeURIComponent(item.root)}&path=${encodeURIComponent(item.folder)}`
        );
        if (files.length) queueB.push({ root: item.root, folder: item.folder, files, name: item.folder.split('/').pop() });
      }
      if (queueB.length) {
        buildFlatTracksB();
        trackIdxB = Math.min(s.playerB.trackIndex || 0, flatTracksB.length - 1);
        bRestorePos = s.playerB.position || 0;
        updateTitleB(true);
        updateTrackCountB();
        const { root, file } = flatTracksB[trackIdxB];
        updateAlbumArt(artB, artBPh, root, file);
        flatTracksB.forEach(t => prefetchMetadata(t.root, t.file).then(() => updateQueueTimeB()));
        // Buffer decoded lazily on first play (AudioContext may not exist yet at restore time)
      }
    }

    updateMediaSession();
  } catch (e) {
    console.warn('State restore failed:', e);
  }
}

window.addEventListener('beforeunload', saveNow);

// ─── Init ─────────────────────────────────────────────────────────────────────

updateMediaSession();
updateKnobPointer(mixBalance);
meterLoop();
restoreState();
