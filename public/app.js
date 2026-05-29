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

let audioCtx, gainNodeA, gainNodeB, gainBFade, gainBStream;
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
  gainBFade   = audioCtx.createGain(); // declick layer — AudioBufferSourceNodes connect here
  gainBStream = audioCtx.createGain(); // declick layer — <audio> stream element connects here
  gainBFade.connect(gainNodeB);
  gainBStream.connect(gainNodeB);
  [audioA, audioA2].forEach(el => audioCtx.createMediaElementSource(el).connect(gainNodeA));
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
    postLog({ event: 'ctx_state_change', state, bIsPlaying, bBuffer: !!bBuffer, resumeA, resumeB });
    if (state === 'interrupted' || state === 'suspended') {
      const pa = !activeA.paused;
      const pb = bIsPlaying;
      if (pa || pb) {
        resumeA = pa; resumeB = pb;
        activeA.pause();
        if (pb) pauseBSource();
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
// stopFlagA/B: set by the stop handler before calling audio.pause().
// iOS Safari fires the pause event asynchronously, so we cannot call
// setPlayerButtons('idle') in the same tick as pause(). The flag lets
// the pause listener resolve to 'idle' instead of 'paused'.
let stopFlagA   = false;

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

function getCurrentTimeB() {
  if (bStreamMode) return activeB.currentTime;
  if (bPauseOffset !== null) return bPauseOffset;
  if (!bIsPlaying || !audioCtx) return bRestorePos;
  return Math.max(0, Math.min(audioCtx.currentTime - bTrackStartTime, bDuration));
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

async function fetchAndDecodeB(root, file, knownGapless) {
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
  postLog({ event: 'decoded', deck: 'b', file, delay, padding, total, duration: buffer.duration, source: trimSource });
  return { buffer, gapless };
}

function tryScheduleNext() {
  if (!bNextBuffer || !bIsPlaying || !audioCtx || bConcatBoundaryTimer) return;
  const now     = audioCtx.currentTime;
  const endTime = bTrackStartTime + bDuration;
  if (endTime - now < 0.5) return; // need margin to build concat and crossfade cleanly

  // Build a concat buffer: full current track + full next track.
  // Playing one continuous source avoids an AudioBufferSourceNode start() at the track boundary,
  // which can emit a hardware-level transient on iOS regardless of gain automation.
  const sr    = audioCtx.sampleRate;
  const numCh = Math.max(bBuffer.numberOfChannels, bNextBuffer.numberOfChannels);
  // Overlap-add crossfade: blend last xLen samples of track N with first xLen samples of track N+1.
  // Equal-power weights (cos²+sin²=1) keep volume constant through the transition — no V-dip.
  // Total buffer is xLen samples shorter than a plain concat.
  const xLen = Math.min(64, (bBuffer.length >> 1), (bNextBuffer.length >> 1));
  const concatLen = bBuffer.length + bNextBuffer.length - xLen;
  const concat = new AudioBuffer({ length: concatLen, numberOfChannels: numCh, sampleRate: sr });
  for (let c = 0; c < numCh; c++) {
    const dst  = concat.getChannelData(c);
    const srcN  = c < bBuffer.numberOfChannels     ? bBuffer.getChannelData(c)     : new Float32Array(bBuffer.length);
    const srcN1 = c < bNextBuffer.numberOfChannels ? bNextBuffer.getChannelData(c) : new Float32Array(bNextBuffer.length);
    // Pre-crossfade: track N up to the blend region
    dst.set(srcN.subarray(0, bBuffer.length - xLen), 0);
    // Crossfade region: equal-power blend of tail of N and head of N+1
    const blendStart = bBuffer.length - xLen;
    for (let i = 0; i < xLen; i++) {
      const t   = i / xLen;
      const wN  = Math.cos(t * Math.PI * 0.5);   // 1→0
      const wN1 = Math.sin(t * Math.PI * 0.5);   // 0→1
      dst[blendStart + i] = srcN[blendStart + i] * wN + srcN1[i] * wN1;
    }
    // Post-crossfade: track N+1 after the blend region
    dst.set(srcN1.subarray(xLen), bBuffer.length);
  }

  // Crossfade from current bSource to the concat source.
  // Both play identical content at the crossover point — the dip is inaudible in context.
  const offset    = Math.min(now - bTrackStartTime, bDuration - 0.02);
  const concatSrc = audioCtx.createBufferSource();
  concatSrc.buffer = concat;
  concatSrc.connect(gainBFade);
  concatSrc.start(now + 0.015, offset + 0.015); // picks up exactly where old source will be
  concatSrc.onended = () => onBSourceEnded(concatSrc);

  gainBFade.gain.cancelScheduledValues(now);
  gainBFade.gain.setTargetAtTime(0, now, 0.003);
  bSource._manual = true;
  try { bSource.stop(now + 0.015); } catch(e) {}
  gainBFade.gain.setValueAtTime(0, now + 0.015);
  gainBFade.gain.linearRampToValueAtTime(1, now + 0.030);
  bSource = concatSrc;

  // Fire state update ~100ms before the track boundary so UI updates at the right time
  bConcatBoundaryTime  = endTime;
  bConcatBoundaryTimer = setTimeout(() => onConcatBoundary(concatSrc), Math.max(50, (endTime - now) * 1000 - 100));

  // Log PCM values at the join point — tells us if silence is still present (trimming wrong)
  // or if the join is amplitude-discontinuous (waveform discontinuity)
  const ch0End   = bBuffer.getChannelData(0);
  const ch0Start = bNextBuffer.getChannelData(0);
  const lastSamples  = Array.from(ch0End.subarray(Math.max(0, bBuffer.length - 8)));
  const firstSamples = Array.from(ch0Start.subarray(0, Math.min(8, bNextBuffer.length)));
  postLog({ event: 'boundary_waveform', deck: 'b',
            lastAbs:  Math.max(...lastSamples.map(v => Math.abs(v))),
            firstAbs: Math.max(...firstSamples.map(v => Math.abs(v))),
            last8: lastSamples.map(v => +v.toFixed(4)),
            first8: firstSamples.map(v => +v.toFixed(4)) });
  postLog({ event: 'next_scheduled', deck: 'b', technique: 'overlap_add',
            concatLen: concat.length, xLen, boundaryAt: endTime, timeUntil: endTime - now,
            audioCtxNow: now });
}

function onConcatBoundary(concatSrc) {
  bConcatBoundaryTimer = null;
  if (bSource !== concatSrc || !bIsPlaying) return;
  const nextIdx       = (trackIdxB + 1) % flatTracksB.length;
  bBuffer             = bNextBuffer;
  bNextBuffer         = null;
  bDuration           = bBuffer.duration;
  bTrackStartTime     = bConcatBoundaryTime;
  bConcatBoundaryTime = null;
  trackIdxB           = nextIdx;
  bClipCheck          = 2;
  updateTitleB(true);
  updateTrackCountB();
  const { root, file } = flatTracksB[trackIdxB];
  updateAlbumArt(artB, artBPh, root, file);
  refreshQueuePanelActive('b');
  preloadNextBBuffer();
  saveNow();
  postLog({ event: 'concat_boundary', deck: 'b', newTrackIdx: trackIdxB, audioCtxNow: audioCtx?.currentTime });
}

function onBSourceEnded(src) {
  if (src._manual || src !== bSource) return;
  // If concat boundary timer didn't fire yet (shouldn't happen), discard it cleanly
  if (bConcatBoundaryTimer) { clearTimeout(bConcatBoundaryTimer); bConcatBoundaryTimer = null; bConcatBoundaryTime = null; }
  bIsPlaying = false;
  bSource    = null;
  const t    = audioCtx.currentTime;
  postLog({ event: 'ended_fired', deck: 'b', trackIdx: trackIdxB,
            audioCtxNow: t, expectedEnd: bTrackStartTime + bDuration,
            delta: t - (bTrackStartTime + bDuration) });
  advanceB();
}

function startBSource(offset = 0, fadeIn = false, trigger = 'unknown') {
  if (bStreamMode) { activeB.pause(); bStreamMode = false; }
  if (bConcatBoundaryTimer) { clearTimeout(bConcatBoundaryTimer); bConcatBoundaryTimer = null; bConcatBoundaryTime = null; }
  const hadSource = !!bSource;
  if (bSource) {
    bSource._manual = true;
    const t = audioCtx.currentTime;
    gainBFade.gain.cancelScheduledValues(t);
    gainBFade.gain.setTargetAtTime(0, t, 0.003);
    bSource.stop(t + 0.015);
    bSource = null;
  }
  const src = audioCtx.createBufferSource();
  src.buffer = bBuffer;
  src.connect(gainBFade);
  const now    = audioCtx.currentTime;
  // hadSource=true: wait 15ms for old source fade-out before new source begins.
  // hadSource=false: wait 5ms for gain=0 to settle across one audio render quantum
  //   before the source's first sample — prevents click when previous gain was non-zero.
  const startAt = hadSource ? now + 0.015 : now + 0.005;
  bTrackStartTime = startAt - offset;
  src.start(startAt, offset);
  bDuration    = bBuffer.duration;
  bIsPlaying   = true;
  bPauseOffset = null;
  bSource      = src;
  src._manual  = false;
  if (hadSource) {
    gainBFade.gain.setValueAtTime(0, startAt);
    gainBFade.gain.linearRampToValueAtTime(1, startAt + 0.015);
  } else {
    gainBFade.gain.cancelScheduledValues(now);
    if (fadeIn) {
      gainBFade.gain.setValueAtTime(0, now);       // silence immediately
      gainBFade.gain.setValueAtTime(0, startAt);   // hold at 0 until source starts
      gainBFade.gain.linearRampToValueAtTime(1, startAt + 0.015);
    } else {
      gainBFade.gain.value = 1;
    }
  }
  src.onended = () => onBSourceEnded(src);
  if (bNextBuffer) tryScheduleNext();
  setPlayerButtons('b', 'playing');
  setPlaybackState('playing');
  const technique = hadSource ? 'crossfade_handoff' : (fadeIn ? 'fade_in' : 'instant');
  bClipCheck = 2; // watch first 2 meter frames (~33ms) for click at transition
  postLog({ event: 'track_started', deck: 'b', trackIdx: trackIdxB, audioCtxNow: now, offset,
            trigger, technique, hadSource, fadeIn, ctxState: audioCtx.state, startAt,
            gainBFadeValue: gainBFade.gain.value });
}

function pauseBSource() {
  if (bStreamMode) {
    if (!bIsPlaying) return;
    bPauseOffset = activeB.currentTime;
    bIsPlaying = false;
    if (audioCtx) {
      const now = audioCtx.currentTime;
      gainBStream.gain.cancelScheduledValues(now);
      gainBStream.gain.setTargetAtTime(0, now, 0.003);
    }
    setTimeout(() => activeB.pause(), 20);
    setPlayerButtons('b', 'paused');
    setPlaybackState('paused');
    postLog({ event: 'pause_b', deck: 'b', trackIdx: trackIdxB, position: bPauseOffset, streamMode: true });
    return;
  }
  if (!bSource || !bIsPlaying) return;
  postLog({ event: 'pause_b', deck: 'b', trackIdx: trackIdxB,
            position: Math.min(audioCtx.currentTime - bTrackStartTime, bDuration),
            ctxState: audioCtx.state });
  if (bConcatBoundaryTimer) { clearTimeout(bConcatBoundaryTimer); bConcatBoundaryTimer = null; bConcatBoundaryTime = null; }
  const now    = audioCtx.currentTime;
  bPauseOffset = Math.min(now - bTrackStartTime, bDuration);
  bIsPlaying   = false;
  const srcToStop = bSource;
  bSource = null;
  srcToStop._manual = true;
  if (audioCtx.state === 'running') {
    gainBFade.gain.cancelScheduledValues(now);
    gainBFade.gain.setValueAtTime(gainBFade.gain.value, now);
    gainBFade.gain.setTargetAtTime(0, now, 0.003);
    srcToStop.stop(now + 0.015);
  } else {
    try { srcToStop.stop(); } catch(e) {}
    gainBFade.gain.value = 0;
  }
  setPlayerButtons('b', 'paused');
  setPlaybackState('paused');
}

async function preloadNextBBuffer() {
  if (flatTracksB.length < 2) return;
  const nextIdx = (trackIdxB + 1) % flatTracksB.length;
  const token   = ++bNextLoadToken;
  const { root, file } = flatTracksB[nextIdx];
  // Check duration before downloading the next track — skip preload for very long tracks to avoid OOM.
  // Long tracks still play directly via playTrackB (stream mode); they just don't get gapless pre-scheduling.
  const gRes = await fetch(gaplessUrl(root, file)).catch(() => null);
  const g    = gRes?.ok ? await gRes.json().catch(() => null) : null;
  if (g?.duration > 600) {
    postLog({ event: 'preload_skip_long', deck: 'b', nextIdx, file, duration: g.duration });
    return;
  }
  try {
    const { buffer } = await fetchAndDecodeB(root, file, g); // pass pre-fetched gapless to avoid double fetch
    if (token === bNextLoadToken) {
      bNextBuffer = buffer;
      postLog({ event: 'next_buffer_ready', deck: 'b', nextIdx, audioCtxNow: audioCtx?.currentTime });
      tryScheduleNext();
    }
  } catch(e) { console.warn('preloadNextBBuffer:', e); }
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
  grillA.style.setProperty('--sp', frac ?? (activeA.duration ? activeA.currentTime / activeA.duration : 0));
}

function updateSeekVisualB(frac) {
  grillB.style.setProperty('--sp', frac ?? (bDuration ? getCurrentTimeB() / bDuration : 0));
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
  const pos = calcQueuePosition(flatTracksA, trackIdxA, activeA.currentTime);
  queueTimeA.textContent = `${formatTime(pos)} of ${formatTime(total)}`;
}

function updateQueueTimeB() {
  if (!flatTracksB.length) { queueTimeB.textContent = ''; return; }
  const total = calcQueueDuration(flatTracksB);
  if (!total) { queueTimeB.textContent = ''; return; }
  const pos = calcQueuePosition(flatTracksB, trackIdxB, getCurrentTimeB());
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
  if (!activeA.src) playTrackA(0, false);
  saveNow();
}

function addSingleFileToQueueA(root, folder, filePath, displayName) {
  queueA.push({ root, folder, files: [filePath], name: displayName });
  buildFlatTracksA();
  updateTitleA(true);
  updateTrackCountA();
  if (queuePanelMode === 'a') renderQueuePanel('a');
  if (!activeA.src) playTrackA(flatTracksA.length - 1, false);
  saveNow();
}

function clearQueueA() {
  queueA = []; flatTracksA = []; trackIdxA = 0;
  activeA.pause(); activeA.src = '';
  preloadA.removeAttribute('src');
  setPlayerButtons('a', 'idle');
  clearAlbumArt(artA, artAPh);
  updateTitleA();
  updateTrackCountA();
  queueTimeA.textContent = '';
  if (queuePanelMode === 'a') renderQueuePanel('a');
  saveNow();
}

function playTrackA(flatIdx, autoplay = true) {
  if (flatIdx < 0 || flatIdx >= flatTracksA.length) return;
  trackIdxA = flatIdx;
  const { root, file } = flatTracksA[flatIdx];
  activeA.src = audioUrl(root, file);
  activeA.load();
  if (autoplay) activeA.play();
  updateTitleA(true);
  updateTrackCountA();
  updateAlbumArt(artA, artAPh, root, file);
  refreshQueuePanelActive('a');
  updateMediaSession();
  preloadNextA();
}

function advanceA() {
  if (!flatTracksA.length) return;
  if (trackIdxA < flatTracksA.length - 1) {
    // Swap to the pre-buffered element; old active will load the next-next track
    [activeA, preloadA] = [preloadA, activeA];
    trackIdxA++;
    activeA.play();
    updateTitleA(true);
    updateTrackCountA();
    const { root, file } = flatTracksA[trackIdxA];
    updateAlbumArt(artA, artAPh, root, file);
    refreshQueuePanelActive('a');
    updateMediaSession();
    preloadNextA();
    saveNow();
  } else {
    activeA.pause(); activeB.pause();
    setPlayerButtons('a', 'idle');
    setPlaybackState('paused');
    saveNow();
  }
}

function rewindA() {
  if (!flatTracksA.length) return;
  if (activeA.currentTime > 5) {
    activeA.currentTime = Math.max(0, activeA.currentTime - 30);
  } else if (trackIdxA > 0) {
    playTrackA(trackIdxA - 1);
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
      preloadNextBBuffer();
      postLog({ event: 'stream_mode_start', deck: 'b', trackIdx: flatIdx, duration: g.duration });
      return;
    }
    // Normal path: decode to AudioBuffer for gapless support
    const { buffer } = await fetchAndDecodeB(root, file, g);
    bBuffer = buffer; bDuration = buffer.duration;
    seekB.value = 0; updateSeekVisualB(0);
    if (autoplay) startBSource(0, true, trigger);
    preloadNextBBuffer();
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
    startBSource(0, true, trigger);
    updateTitleB(true);
    updateTrackCountB();
    const { root, file } = flatTracksB[trackIdxB];
    updateAlbumArt(artB, artBPh, root, file);
    refreshQueuePanelActive('b');
    preloadNextBBuffer();
    saveNow();
  } else {
    // next buffer not ready in time — full reload (gap acceptable)
    trackIdxB = nextIdx;
    playTrackB(nextIdx, true, trigger).then(() => saveNow());
  }
}

// ─── Pre-buffer ───────────────────────────────────────────────────────────────

function preloadNextA() {
  if (trackIdxA + 1 >= flatTracksA.length) {
    preloadA.removeAttribute('src');
    return;
  }
  const { root, file } = flatTracksA[trackIdxA + 1];
  preloadA.src = audioUrl(root, file);
  preloadA.load();
}

function preloadNextB() { preloadNextBBuffer(); } // kept for safety; delegates to AudioBuffer path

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
  overlaySheet.classList.remove('open');
  queuePanelMode = null;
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

[audioA, audioA2].forEach(el => {
  el.addEventListener('play', () => {
    if (el !== activeA) return;
    setPlayerButtons('a', 'playing');
    setPlaybackState('playing');
    updateMediaSession();
  });
  el.addEventListener('pause', () => {
    if (el !== activeA) return;
    // stopFlagA redirects to 'idle' when stop was pressed while playing.
    const state = stopFlagA ? 'idle' : 'paused';
    stopFlagA = false;
    setPlayerButtons('a', state);
    setPlaybackState('paused');
    saveNow();
  });
  el.addEventListener('ended', () => { if (el === activeA) advanceA(); });
  el.addEventListener('timeupdate', () => {
    if (el !== activeA || seekingA || !el.duration) return;
    seekA.value = (el.currentTime / el.duration) * 100;
    updateSeekVisualA();
    updateQueueTimeA();
    scheduleSave();
  });
  el.addEventListener('loadedmetadata', () => {
    if (el !== activeA) return;
    seekA.value = 0;
    updateSeekVisualA(0);
  });
});

btnAPlay.addEventListener('click', async () => {
  if (!flatTracksA.length || !activeA.paused) return;
  initAudioContext(); await resumeWithFade();
  activeA.play();
});
btnAPause.addEventListener('click', async () => {
  if (!flatTracksA.length) return;
  if (activeA.paused) { initAudioContext(); await resumeWithFade(); activeA.play(); }
  else activeA.pause();
});
btnAStop.addEventListener('click', () => {
  // playing  → flag set; pause event will resolve to 'idle' not 'paused'
  // paused   → audio already stopped; clear latch directly (no event fires)
  // idle     → no-op
  if (!activeA.paused) {
    stopFlagA = true;
    activeA.pause();
  } else {
    setPlayerButtons('a', 'idle');
  }
});
btnAPrev.addEventListener('click', rewindA);
btnANext.addEventListener('click', advanceA);
btnARev.addEventListener('click', () => {
  if (!flatTracksA.length) return;
  activeA.currentTime = Math.max(0, activeA.currentTime - 30);
});
btnACue.addEventListener('click', () => {
  if (!flatTracksA.length || !activeA.duration) return;
  activeA.currentTime = Math.min(activeA.duration - 0.5, activeA.currentTime + 30);
});

function seekBTo(newPos) {
  if (bStreamMode) {
    if (bIsPlaying && audioCtx) {
      // Fade out, seek, fade in — prevents click from position jump while playing
      const now = audioCtx.currentTime;
      gainBStream.gain.cancelScheduledValues(now);
      gainBStream.gain.setTargetAtTime(0, now, 0.003);
      setTimeout(() => {
        if (!bStreamMode || !bIsPlaying) return;
        activeB.currentTime = newPos;
        if (bDuration) { seekB.value = (newPos / bDuration) * 100; updateSeekVisualB(newPos / bDuration); }
        const t = audioCtx.currentTime;
        gainBStream.gain.cancelScheduledValues(t);
        gainBStream.gain.setValueAtTime(0, t);
        gainBStream.gain.linearRampToValueAtTime(1, t + 0.015);
      }, 20);
    } else {
      activeB.currentTime = newPos;
      bPauseOffset = newPos;
      if (bDuration) { seekB.value = (newPos / bDuration) * 100; updateSeekVisualB(newPos / bDuration); }
    }
    postLog({ event: 'seek_b', deck: 'b', position: newPos, wasPlaying: bIsPlaying,
              technique: bIsPlaying ? 'stream_fade_seek' : 'stream_seek_paused' });
    return;
  }
  if (bIsPlaying) {
    startBSource(newPos, true, 'seek'); // logs track_started with technique
  } else {
    bPauseOffset = newPos;
    if (bDuration) { seekB.value = (newPos / bDuration) * 100; updateSeekVisualB(newPos / bDuration); }
    postLog({ event: 'seek_b', deck: 'b', position: newPos, wasPlaying: false, technique: 'position_update_only' });
  }
}
btnBRev.addEventListener('click', () => {
  postLog({ event: 'btn_click', btn: 'b-rev', bIsPlaying, bStreamMode, ctxState: audioCtx?.state });
  if (!bDuration) return;
  seekBTo(Math.max(0, getCurrentTimeB() - 30));
});
btnBCue.addEventListener('click', () => {
  postLog({ event: 'btn_click', btn: 'b-cue', bIsPlaying, bStreamMode, ctxState: audioCtx?.state });
  if (!bDuration) return;
  seekBTo(Math.min(bDuration - 0.5, getCurrentTimeB() + 30));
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
});
seekA.addEventListener('change', () => {
  activeA.currentTime = (seekA.value / 100) * (activeA.duration || 0);
  seekingA = false;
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
  const ct = getCurrentTimeB();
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
    startBSource(bPauseOffset ?? 0, true, 'play');
  } else if (flatTracksB.length) {
    // No buffer yet (fresh restore) — playTrackB handles long-track detection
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
    pauseBSource();
  } else if (bBuffer) {
    initAudioContext(); await resumeWithFade();
    startBSource(bPauseOffset ?? 0, true, 'resume');
  }
});
btnBStop.addEventListener('click', () => {
  postLog({ event: 'btn_click', btn: 'b-stop', bIsPlaying, ctxState: audioCtx?.state });
  if (bIsPlaying) pauseBSource();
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
  seekBTo(pos);
  saveNow();
});

// ─── iOS lock/unlock ──────────────────────────────────────────────────────────

document.addEventListener('visibilitychange', async () => {
  postLog({ event: 'visibility_change', visibilityState: document.visibilityState,
            resumeA, resumeB, bBuffer: !!bBuffer, bPauseOffset, ctxState: audioCtx?.state });
  if (document.visibilityState === 'visible' && audioCtx) {
    await resumeWithFade();
    setTimeout(() => {
      if (resumeA) activeA.play(); else activeA.pause();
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
          startBSource(bPauseOffset ?? 0, true, 'visibility');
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
  const title  = track ? baseName(track.file) : 'Dual Source Audio';
  const artist = track ? queueA[track.queueIdx].name : '';
  navigator.mediaSession.metadata = new MediaMetadata({ title, artist, album: 'Dual Source Audio' });

  navigator.mediaSession.setActionHandler('play', async () => {
    postLog({ event: 'mediasession_play', resumeA, resumeB, bBuffer: !!bBuffer, bPauseOffset, bIsPlaying, ctxState: audioCtx?.state });
    await resumeWithFade();
    if (resumeA) activeA.play();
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
        startBSource(bPauseOffset ?? 0, true, 'mediasession');
      }
    }
    if (!resumeA && !resumeB && flatTracksA.length) activeA.play();
    resumeA = false; resumeB = false;
    setPlaybackState('playing');
  });
  navigator.mediaSession.setActionHandler('pause', () => {
    postLog({ event: 'mediasession_pause', bIsPlaying, ctxState: audioCtx?.state });
    activeA.pause();
    if (bIsPlaying) pauseBSource();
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
      position:   activeA.currentTime || 0,
    },
    playerB: {
      queue:      queueB.map(q => ({ root: q.root, folder: q.folder })),
      trackIndex: trackIdxB,
      position:   getCurrentTimeB(),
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
        updateTitleA(true);
        updateTrackCountA();
        const { root, file } = flatTracksA[trackIdxA];
        activeA.src = audioUrl(root, file);
        activeA.load();
        updateAlbumArt(artA, artAPh, root, file);
        const pos = s.playerA.position || 0;
        if (pos > 0) activeA.addEventListener('loadedmetadata', () => { activeA.currentTime = pos; }, { once: true });
        flatTracksA.forEach(t => prefetchMetadata(t.root, t.file).then(() => updateQueueTimeA()));
        preloadNextA();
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
