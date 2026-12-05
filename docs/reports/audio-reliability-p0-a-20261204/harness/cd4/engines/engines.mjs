// NEM-027 C/D-4 C4-2 — browser qualification, instrumentation v5b (derived from C/D-3 rev b; PA-CD-15 limits addressed).
//
// Capture: the media element's decoded output is recorded sample-accurately in an AudioWorklet; every block carries the
// ABSOLUTE context frame of its first sample (ScriptProcessor fallback recorded if AudioWorklet is unavailable).
// Element clock: while playing, (AudioContext.currentTime, element.currentTime) pairs are sampled every ~15 ms and fitted
// by least squares, element = a + b * contextTime (b must equal the playback rate within 1 %). A captured snippet whose
// first sample is context frame F therefore has element time a + b * F / R with sub-millisecond fit error, instead of
// the C/D-3 per-callback currentTime reading (main-thread jitter = the dominant C/D-3 uncertainty).
//     delta = content time located in the independent ffmpeg decode of the source as served (NCC) - fitted element time
// The per-engine, per-rate constant part of delta (pipeline latency) is calibrated on known-answer single-file
// controls (engine_report.py); landing error = delta - calibrated latency. Fit residuals are reported per measurement.
// v5 (smoke, superseded): referenced the first non-zero output sample ("onset"); invalid because stale output can
// precede and decoder-primed silent frames can follow the start of new playback (onset error tracked onset delay).
// The onset estimate is kept as a diagnostic only.
// Cold = first seek on a FRESH element per target; warm = forward / backward / forward-again passes on one element.
// 2x: preservesPitch off; seek to boundary - 2 s so the second snippet lies after the boundary (crossing demonstrated).
// Served from http://localhost (secure context) through a local proxy to the disposable MinIO on the internal network.
// Autoplay: if play() is refused (WebKit NotAllowedError), each new element is started inside a trusted click issued by
// the driver, then paused; counted in gestureUnlocks / gestureUnlockFailures (C/D-4 WebKit remediation).
// usage: node engines.mjs <playwright-core dir> <chromium|firefox|webkit> <minio-base-url> <out.json>
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';

const [pwDir, engine, upstream, outFile] = process.argv.slice(2);
const require = createRequire(import.meta.url);
const pw = require(pwDir);
const up = new URL(upstream);

// local secure-context proxy: http://localhost:8080/<file> -> <upstream>/<file> (Range and conditional headers kept)
const proxy = http.createServer((req, res) => {
  const headers = { ...req.headers, host: up.host };
  const r = http.request({ host: up.hostname, port: up.port, path: up.pathname + req.url.replace(/^\//, ''), method: req.method, headers }, (u) => {
    res.writeHead(u.statusCode, u.headers); u.pipe(res);
  });
  r.on('error', () => { try { res.writeHead(502); res.end(); } catch (e) { /* ignore */ } });
  req.pipe(r);
});
await new Promise((r) => proxy.listen(8080, '127.0.0.1', r));
const base = 'http://localhost:8080/';

const launch = {
  chromium: () => pw.chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }),
  firefox: () => pw.firefox.launch({ firefoxUserPrefs: { 'media.autoplay.default': 0, 'media.autoplay.block-webaudio': false, 'media.autoplay.blocking_policy': 0 } }),
  webkit: () => pw.webkit.launch(),
}[engine];

const manifest = await (await fetch(base + 'manifest.json')).json();
const browser = await launch();
const context = await browser.newContext();
const page = await context.newPage();
const consoleLog = [];
page.on('console', (m) => consoleLog.push(m.text().slice(0, 300)));
await page.goto(base + 'index.html');
const env = await page.evaluate(() => ({ secure: window.isSecureContext, worklet: typeof AudioWorkletNode, ua: navigator.userAgent }));
const results = { engine, version: browser.version(), instrumentation: 'v5b-clockfit-worklet', env, files: [] };
const only = process.env.NEM027_ONLY ? process.env.NEM027_ONLY.split(',') : null;

for (const f of manifest.files) {
  if (only && !only.some((o) => f.name.startsWith(o))) continue;
  const t0 = Date.now();
  let r;
  const clicker = setInterval(() => { page.mouse.click(2, 2).catch(() => {}); }, 400);   // trusted gestures for the autoplay unlock
  try {
    r = await Promise.race([page.evaluate(runFile, { base, f }),
      new Promise((_, rej) => setTimeout(() => rej(new Error('per-file driver timeout')), f.repeat ? 900000 : 400000))]);
  } catch (e) {
    r = { file: f.name, kind: f.kind, sr: f.sr, refDuration: f.refDuration, instrumentationError: String(e).slice(0, 300) };
    try { await page.goto(base + 'index.html'); } catch (e2) { /* ignore */ }
  }
  clearInterval(clicker);
  r.wallMs = Date.now() - t0;
  results.files.push(r);
  fs.writeFileSync(outFile, JSON.stringify(results, null, 1));
  console.error(`${engine} ${f.name} done in ${r.wallMs} ms${r.instrumentationError ? ' BLOCKED: ' + r.instrumentationError : ''}`);
}
results.console = consoleLog.slice(0, 50);
fs.writeFileSync(outFile, JSON.stringify(results, null, 1));
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 15000))]);
proxy.closeAllConnections(); proxy.close();
process.exit(0);                       // v5 smoke: keep-alive connections kept the process alive after results

// ───────────────────────────── in-page code ─────────────────────────────
async function runFile({ base, f }) {
  const out = { file: f.name, kind: f.kind, refDuration: f.refDuration, sr: f.sr };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const withTO = (p, ms, label) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout:' + label)), ms))]);
  const waitEv = (el, ev, ms) => new Promise((res) => {
    let done = false;
    const h = () => { if (!done) { done = true; res(true); } };
    el.addEventListener(ev, h, { once: true });
    setTimeout(() => { if (!done) { done = true; el.removeEventListener(ev, h); res(false); } }, ms);
  });
  const ab = await (await fetch(base + f.ref)).arrayBuffer();
  const i16 = new Int16Array(ab); const ref = new Float32Array(i16.length);
  for (let i = 0; i < i16.length; i++) ref[i] = i16[i] / 32768;
  const SR = f.sr;
  let ctx;
  try { ctx = new AudioContext({ sampleRate: SR }); } catch (e) { ctx = new AudioContext(); }
  const R = ctx.sampleRate; out.ctxRate = R;
  try { await withTO(ctx.resume(), 5000, 'ctx.resume'); } catch (e) { out.ctxState = ctx.state; out.instrumentationError = 'AudioContext did not start'; return out; }
  out.ctxState = ctx.state;
  // capture node
  let chunks = null, capNode, mode;
  try {
    await withTO(ctx.audioWorklet.addModule(base + 'capture-worklet.js'), 5000, 'addModule');
    capNode = new AudioWorkletNode(ctx, 'nem027-cap', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit', channelInterpretation: 'speakers' });
    capNode.port.onmessage = (e) => { if (chunks && e.data.d) chunks.push(e.data); };
    mode = 'audioworklet';
  } catch (e) {
    const sp = ctx.createScriptProcessor(512, 1, 1); let frame = 0;
    sp.onaudioprocess = (ev) => { const d = ev.inputBuffer.getChannelData(0); if (chunks) chunks.push({ f0: frame, d: new Float32Array(d) }); frame += d.length; ev.outputBuffer.getChannelData(0).fill(0); };
    capNode = sp; mode = 'scriptprocessor (' + String(e).slice(0, 60) + ')';
  }
  capNode.connect(ctx.destination);
  out.captureMode = mode;
  const startCap = () => { chunks = []; if (capNode.port) capNode.port.postMessage('start'); };
  const stopCap = async () => { if (capNode.port) { capNode.port.postMessage('stop'); await sleep(60); } const c = chunks; chunks = null; return c; };

  // element management
  let audio = null, srcNode = null; const events = [];
  async function newElement() {
    if (audio) { try { audio.pause(); srcNode.disconnect(); audio.removeAttribute('src'); audio.load(); } catch (e) { /* ignore */ } }
    audio = new Audio(); audio.preload = 'auto';
    for (const ev of ['ended', 'error', 'stalled', 'waiting', 'emptied']) audio.addEventListener(ev, () => events.push({ ev, t: audio.currentTime, w: performance.now() }));
    audio.src = base + f.name;
    const ok = await waitEv(audio, 'loadedmetadata', 20000);
    if (!ok) return false;
    await waitEv(audio, 'canplay', 10000);
    srcNode = ctx.createMediaElementSource(audio); srcNode.connect(capNode);
    // autoplay policy (WebKit: NotAllowedError without a user gesture): if a probe play() is refused, start the element
    // inside a trusted click (the driver clicks the page periodically) and pause it again; recorded as gestureUnlocks
    try { await withTO(audio.play(), 3000, 'probe-play'); audio.pause(); }
    catch (e) {
      if (e && e.name === 'NotAllowedError') {
        const unlocked = await new Promise((res) => {
          const h = () => { audio.play().then(() => { audio.pause(); res(true); }, () => res(false)); };
          document.addEventListener('click', h, { once: true });
          setTimeout(() => { document.removeEventListener('click', h); res(false); }, 10000);
        });
        out.gestureUnlocks = (out.gestureUnlocks || 0) + (unlocked ? 1 : 0);
        if (!unlocked) out.gestureUnlockFailures = (out.gestureUnlockFailures || 0) + 1;
      } else audio.pause();
    }
    return true;
  }
  function play() {
    const p = audio.play();
    if (p && p.catch) p.catch((e) => { out.playRejections = (out.playRejections || 0) + 1; const k = (e && e.name) || 'unknown'; out.playRejectionNames = Object.assign(out.playRejectionNames || {}, { [k]: ((out.playRejectionNames || {})[k] || 0) + 1 }); });
  }
  async function seekTo(t) {
    audio.pause(); audio.currentTime = t;
    const ok = await waitEv(audio, 'seeked', 10000);
    return { ok, landing: audio.currentTime };
  }
  function toSR(buf) {
    if (R === SR) return buf;
    const n = Math.floor(buf.length * SR / R), o = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = i * R / SR, k = Math.floor(x), fr = x - k; o[i] = (buf[k] || 0) * (1 - fr) + (buf[k + 1] || 0) * fr; }
    return o;
  }
  function envl(sig, a, n, hop) { const e = new Float32Array(n); for (let j = 0; j < n; j++) { let s = 0; const o = a + j * hop; for (let k = 0; k < hop; k++) { const v = sig[o + k] || 0; s += v * v; } e[j] = Math.sqrt(s / hop); } return e; }
  function ncc(a, b) { let sa = 0, sb = 0; const n = a.length; for (let i = 0; i < n; i++) { sa += a[i]; sb += b[i]; } const ma = sa / n, mb = sb / n; let num = 0, da = 0, db = 0; for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; num += x * y; da += x * x; db += y * y; } return da && db ? num / Math.sqrt(da * db) : 0; }
  function locate(snip, around) {
    const hop = Math.round(SR / 100), n = Math.floor(snip.length / hop);
    if (n < 20) return null;
    const se = envl(snip, 0, n, hop);
    const lo = Math.max(0, Math.round((around - 4) * SR)), hi = Math.min(ref.length - snip.length, Math.round((around + 4) * SR));
    let best = -2, bestPos = -1;
    for (let p = lo; p <= hi; p += hop) { const c = ncc(se, envl(ref, p, n, hop)); if (c > best) { best = c; bestPos = p; } }
    if (bestPos < 0) return null;
    const L = Math.min(snip.length, Math.round(0.4 * SR)), W = Math.round(0.02 * SR);
    let fb = -2, fp = bestPos;
    for (let p = Math.max(0, bestPos - W); p <= Math.min(ref.length - L, bestPos + W); p++) { const c = ncc(snip.subarray(0, L), ref.subarray(p, p + L)); if (c > fb) { fb = c; fp = p; } }
    return { contentT: fp / SR, coarse: best, fine: fb };
  }
  // capture `seconds` of output starting with play(); returns contiguous samples + onset index
  async function playCapture(seconds, rate) {
    audio.playbackRate = rate || 1;
    const evBefore = events.length, pairs = [];
    startCap(); play();
    const want = Math.round(seconds * R), tEnd = performance.now() + seconds * 1000 + 6000;
    let got = 0;
    while (performance.now() < tEnd) {
      await sleep(15);
      if (!audio.paused) pairs.push([ctx.currentTime, audio.currentTime]);
      got = chunks.reduce((s, c) => s + c.d.length, 0); if (got >= want + R) break;
    }
    audio.pause(); const cs = await stopCap(); audio.playbackRate = 1;
    if (!cs || !cs.length) return { content: 'NO_AUDIO_CAPTURED' };
    let gaps = 0; for (let i = 1; i < cs.length; i++) if (cs[i].f0 !== cs[i - 1].f0 + cs[i - 1].d.length) gaps++;
    const all = new Float32Array(cs.reduce((s, c) => s + c.d.length, 0)); const starts = []; let o = 0;
    for (const c of cs) { starts.push(o); all.set(c.d, o); o += c.d.length; }
    const frameAt = (i) => { let j = 0; while (j + 1 < starts.length && starts[j + 1] <= i) j++; return cs[j].f0 + (i - starts[j]); };
    let i0 = 0; while (i0 < all.length && Math.abs(all[i0]) < 1e-6) i0++;
    if (i0 >= all.length - 10) return { content: 'SILENT_CAPTURE', captured: all.length };
    let zr = 0, run = 0; for (let i = i0; i < all.length; i++) { if (Math.abs(all[i]) < 1e-9) { run++; zr = Math.max(zr, run); } else run = 0; }
    // clock fit on pairs where the element clock advances (skip the first 150 ms of playback)
    const adv = pairs.filter((p, k) => k > 0 && p[1] > pairs[0][1]);
    const use = adv.filter((p) => p[0] >= (adv.length ? adv[0][0] + 0.15 : 0));
    let fit = null;
    if (use.length >= 8) {
      const n = use.length, mx = use.reduce((s, p) => s + p[0], 0) / n, my = use.reduce((s, p) => s + p[1], 0) / n;
      let sxy = 0, sxx = 0; for (const p of use) { sxy += (p[0] - mx) * (p[1] - my); sxx += (p[0] - mx) ** 2; }
      const b = sxy / sxx, a = my - b * mx;
      const res = use.map((p) => p[1] - (a + b * p[0])), rms = Math.sqrt(res.reduce((s, x) => s + x * x, 0) / n);
      fit = { a, b: +b.toFixed(5), n, rmsS: +rms.toFixed(5), maxResS: +Math.max(...res.map(Math.abs)).toFixed(4), rateOk: Math.abs(b / (rate || 1) - 1) <= 0.01 };
    }
    const elementAt = (i) => (fit ? fit.a + fit.b * frameAt(i) / R : null);
    return { all, i0, elementAt, fit, captureGaps: gaps, zeroRunMaxS: +(zr / R).toFixed(4), onsetDelayS: +(i0 / R).toFixed(4), eventsDuring: events.slice(evBefore).map((e) => e.ev) };
  }
  // landing measurement: snippets at onset + k1 and onset + k1 + 0.6 s (continuity)
  async function measureAt(landing) {
    const c = await playCapture(2.4);
    if (!c.all) return c;
    const k1 = 0.3, k2 = 0.9, n = Math.round(0.5 * R);
    const a0 = c.i0 + Math.round(k1 * R), b0 = c.i0 + Math.round(k2 * R);
    if (b0 + n > c.all.length) return { content: 'SHORT_CAPTURE' };
    const A = locate(toSR(c.all.subarray(a0, a0 + n)), landing + k1), B = locate(toSR(c.all.subarray(b0, b0 + n)), landing + k2);
    if (!A || !B) return { content: 'NOT_LOCATED' };
    const conf = Math.min(A.fine, B.fine), ea = c.elementAt(a0), eb = c.elementAt(b0);
    return { content: conf >= 0.6 ? 'LOCATED' : 'LOW_CONFIDENCE', ncc: +conf.toFixed(3),
      delta: ea === null ? null : +(A.contentT - ea).toFixed(4), deltaB: eb === null ? null : +(B.contentT - eb).toFixed(4),
      clockFit: c.fit && { b: c.fit.b, n: c.fit.n, rmsS: c.fit.rmsS, maxResS: c.fit.maxResS, rateOk: c.fit.rateOk },
      continuityErrS: +((B.contentT - A.contentT) - (k2 - k1)).toFixed(4), contentT: +A.contentT.toFixed(4),
      onsetErrS_diagnostic: +(A.contentT - (landing + k1)).toFixed(4), onsetDelayS: c.onsetDelayS,
      captureGaps: c.captureGaps, zeroRunMaxS: c.zeroRunMaxS, eventsDuring: c.eventsDuring };
  }

  if (!(await newElement())) { out.loaded = false; out.mediaError = audio.error ? audio.error.code : 'timeout'; return out; }
  out.loaded = true; out.reportedDuration = audio.duration;
  out.seeks = [];
  const fwd = [...f.seekTargets].sort((a, b) => a - b);
  // cold: fresh element per target
  if (f.repeat) {
    for (const t of fwd) {
      if (!(await newElement())) { out.seeks.push({ target: t, direction: 'cold', state: 'cold', content: 'LOAD_FAILED' }); continue; }
      const s = await seekTo(t);
      const m = s.ok ? await measureAt(s.landing) : { content: 'SEEK_TIMEOUT' };
      out.seeks.push({ target: t, direction: 'cold', state: 'cold', ...s, ...m });
    }
    await newElement();
  }
  const passes = f.repeat ? [['forward', fwd], ['backward', [...fwd].reverse()], ['forward2', fwd]] : [['forward', fwd]];
  for (const [dir, list] of passes) {
    for (const t of list) {
      const s = await seekTo(t);
      const m = s.ok ? await measureAt(s.landing) : { content: 'SEEK_TIMEOUT' };
      out.seeks.push({ target: t, direction: dir, state: f.repeat ? 'warm' : 'single', ...s, ...m });
    }
  }
  // boundaries: A at onset + 0.3 s (before), B at onset + 3.1 s (after); shift and absolute (onset-referenced) errors
  out.boundaries = [];
  for (const b of f.boundaries) {
    const s = await seekTo(Math.max(0, b - 2.5));
    const c = await playCapture(4.2);
    const r = { boundary: b, seekOk: s.ok, landing: s.landing };
    if (c.all && c.all.length - c.i0 > 3.8 * R) {
      const n = Math.round(0.6 * R), ia = c.i0 + Math.round(0.3 * R), ib = c.i0 + Math.round(3.1 * R);
      const A = locate(toSR(c.all.subarray(ia, ia + n)), s.landing + 0.3), B = locate(toSR(c.all.subarray(ib, ib + n)), s.landing + 3.1);
      if (A && B) {
        Object.assign(r, { before: { contentT: +A.contentT.toFixed(4), ncc: +A.fine.toFixed(3) }, after: { contentT: +B.contentT.toFixed(4), ncc: +B.fine.toFixed(3) },
          shiftAcrossBoundaryS: +((B.contentT - A.contentT) - 2.8).toFixed(4), errBeforeS: +(A.contentT - (s.landing + 0.3)).toFixed(4),
          errAfterS: +(B.contentT - (s.landing + 3.1)).toFixed(4), crossedByContent: A.contentT < b && B.contentT > b,
          deltaBefore: c.fit ? +(A.contentT - c.elementAt(ia)).toFixed(4) : null, deltaAfter: c.fit ? +(B.contentT - c.elementAt(ib)).toFixed(4) : null,
          clockFit: c.fit && { b: c.fit.b, rmsS: c.fit.rmsS, rateOk: c.fit.rateOk } });
      } else r.content = 'NOT_LOCATED';
      Object.assign(r, { zeroRunMaxS: c.zeroRunMaxS, captureGaps: c.captureGaps, eventsDuring: c.eventsDuring });
    } else r.content = c.content || 'SHORT_CAPTURE';
    out.boundaries.push(r);
  }
  // 2x across the first boundary (or at 25 % for single files): content evidence, crossing demonstrated
  {
    const b = f.boundaries.length ? f.boundaries[0] : null;
    const start = b !== null ? Math.max(0, b - 2.0) : Math.max(0, 0.25 * f.refDuration);
    for (const k of ['preservesPitch', 'mozPreservesPitch', 'webkitPreservesPitch']) { try { audio[k] = false; } catch (e) { /* ignore */ } }
    const s = await seekTo(start);
    const c = await playCapture(1.9, 2);
    for (const k of ['preservesPitch', 'mozPreservesPitch', 'webkitPreservesPitch']) { try { audio[k] = true; } catch (e) { /* ignore */ } }
    const r = { seekOk: s.ok, landing: s.landing, boundary: b };
    if (c.all && c.all.length - c.i0 > 1.7 * R) {
      const stretch = (sig) => { const o = new Float32Array(sig.length * 2); for (let i = 0; i < o.length; i++) { const x = i / 2, k = Math.floor(x), fr = x - k; o[i] = (sig[k] || 0) * (1 - fr) + (sig[k + 1] || 0) * fr; } return o; };
      const n = Math.round(0.35 * R), k1 = c.i0 + Math.round(0.3 * R), k2 = k1 + Math.round(1.2 * R);
      const A = locate(toSR(stretch(c.all.subarray(k1, k1 + n))), s.landing + 0.6), B = locate(toSR(stretch(c.all.subarray(k2, k2 + n))), s.landing + 3.0);
      if (A && B) Object.assign(r, { nccA: +A.fine.toFixed(3), nccB: +B.fine.toFixed(3), contentA: +A.contentT.toFixed(4), contentB: +B.contentT.toFixed(4),
        onsetErrS: +(A.contentT - (s.landing + 0.6)).toFixed(4), contentAdvanceS: +(B.contentT - A.contentT).toFixed(4), expectedAdvanceS: 2.4,
        rateErrS: +((B.contentT - A.contentT) - 2.4).toFixed(4), crossedByContent: b !== null ? (A.contentT < b && B.contentT > b) : null,
        clockFit: c.fit && { b: c.fit.b, rmsS: c.fit.rmsS, rateOk: c.fit.rateOk } });
      else r.content = 'NOT_LOCATED';
      Object.assign(r, { zeroRunMaxS: c.zeroRunMaxS, eventsDuring: c.eventsDuring });
    } else r.content = c.content || 'SHORT_CAPTURE';
    out.rate2x = r;
  }
  // beginning
  { const s = await seekTo(0); const m = s.ok ? await measureAt(s.landing) : { content: 'SEEK_TIMEOUT' }; out.beginning = { ...s, ...m }; }
  // end: listener attached BEFORE play (C/D-3 WebKit race)
  {
    const D = f.refDuration; const s = await seekTo(Math.max(0, D - 2.5)); const evBefore = events.length;
    let restart = false, last = audio.currentTime; const watch = setInterval(() => { const c = audio.currentTime; if (c + 1 < last) restart = true; last = c; }, 50);
    const endedP = waitEv(audio, 'ended', 9000);
    play();
    const ended = await endedP;
    clearInterval(watch);
    out.end = { seekOk: s.ok, ended, endedAt: audio.currentTime, prematureEnded: ended && audio.currentTime < D - 0.5, restartDetected: restart, eventsSince: events.slice(evBefore).map((e) => ({ ev: e.ev, t: e.t })) };
  }
  out.events = events.slice(0, 40).map((e) => ({ ev: e.ev, t: e.t }));
  try { audio.pause(); audio.removeAttribute('src'); audio.load(); ctx.close(); } catch (e) { /* ignore */ }
  return out;
}
