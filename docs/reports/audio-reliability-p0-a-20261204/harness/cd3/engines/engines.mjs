// NEM-027 C/D-3 C3-1 — browser qualification (derived from the C/D-2 v4 instrumentation; PA-CD-15 corrections):
// repeated seeks (forward / backward / forward-again; cold vs warm), 2x content evidence with pitch preservation
// off, absolute boundary drift. Revision b: bounded ctx.resume()/play() and per-file driver timeout (hang -> BLOCKED). Evaluation (calibration, uncertainty, aggregation) is in engine_report.py.
// Runs inside mcr.microsoft.com/playwright:v1.59.1-noble on an internal Docker network with a
// disposable MinIO serving the page, the audio files and independent ffmpeg reference PCM.
// usage: node engines.mjs <playwright-core dir> <chromium|firefox|webkit> <base-url> <out.json>
// Content verification: the engine's actual audio output (MediaElementSource -> ScriptProcessor) is
// cross-correlated with the reference PCM. currentTime alone is never accepted as evidence.
import fs from 'node:fs';
import { createRequire } from 'node:module';

const [pwDir, engine, base, outFile] = process.argv.slice(2);
const require = createRequire(import.meta.url);
const pw = require(pwDir);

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
const results = { engine, version: browser.version(), files: [] };

for (const f of manifest.files) {
  const t0 = Date.now();
  let r;
  try {
    r = await Promise.race([page.evaluate(runFile, { base, f }),
      new Promise((_, rej) => setTimeout(() => rej(new Error('per-file driver timeout')), f.repeat ? 600000 : 300000))]);
  } catch (e) {
    r = { file: f.name, kind: f.kind, sr: f.sr, refDuration: f.refDuration, instrumentationError: String(e).slice(0, 300) };
    try { await page.goto(base + 'index.html'); } catch (e2) { /* ignore */ }
  }
  r.wallMs = Date.now() - t0;
  results.files.push(r);
  fs.writeFileSync(outFile, JSON.stringify(results, null, 1));
  console.error(`${engine} ${f.name} done in ${r.wallMs} ms`);
}
results.console = consoleLog.slice(0, 50);
fs.writeFileSync(outFile, JSON.stringify(results, null, 1));
await browser.close();

// ───────────────────────────── in-page code ─────────────────────────────
async function runFile({ base, f }) {
  const out = { file: f.name, kind: f.kind, refDuration: f.refDuration, sr: f.sr };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const withTO = (p, ms, label) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout:' + label)), ms))]);
  const play = () => withTO(audio.play(), 5000, 'play').catch((e) => { out.playErrors = (out.playErrors || 0) + 1; });
  const waitEv = (el, ev, ms) => new Promise((res) => {
    let done = false;
    const h = () => { if (!done) { done = true; res(true); } };
    el.addEventListener(ev, h, { once: true });
    setTimeout(() => { if (!done) { done = true; el.removeEventListener(ev, h); res(false); } }, ms);
  });
  // reference PCM (independent continuous ffmpeg decode, mono s16le at the file's own rate)
  const ab = await (await fetch(base + f.ref)).arrayBuffer();
  const i16 = new Int16Array(ab);
  const ref = new Float32Array(i16.length);
  for (let i = 0; i < i16.length; i++) ref[i] = i16[i] / 32768;
  const SR = f.sr;

  const audio = new Audio();
  audio.preload = 'auto';
  const events = [];
  for (const ev of ['ended', 'error', 'stalled', 'waiting', 'emptied']) audio.addEventListener(ev, () => events.push({ ev, t: audio.currentTime }));
  audio.src = base + f.name;
  out.loaded = await waitEv(audio, 'loadedmetadata', 20000);
  if (!out.loaded) { out.mediaError = audio.error ? audio.error.code : 'timeout'; return out; }
  await waitEv(audio, 'canplay', 10000);
  out.reportedDuration = audio.duration;
  let ctx;
  try { ctx = new AudioContext({ sampleRate: SR }); } catch (e) { ctx = new AudioContext(); }
  out.ctxRate = ctx.sampleRate;
  const node = ctx.createMediaElementSource(audio);
  const proc = ctx.createScriptProcessor(512, 1, 1);   // small blocks: element-time sampling every ~23 ms
  let rec = null;
  proc.onaudioprocess = (e) => {
    if (rec) rec.push({ data: new Float32Array(e.inputBuffer.getChannelData(0)), mediaT: audio.currentTime });
    e.outputBuffer.getChannelData(0).fill(0);
  };
  node.connect(proc); proc.connect(ctx.destination);
  try { await withTO(ctx.resume(), 5000, 'ctx.resume'); } catch (e) { out.ctxState = ctx.state; out.instrumentationError = 'AudioContext did not start (' + String(e).slice(0, 60) + ')'; return out; }
  out.ctxState = ctx.state;

  function toSR(buf, rate) { // linear resample to the reference rate
    if (rate === SR) return buf;
    const n = Math.floor(buf.length * SR / rate), o = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = i * rate / SR, k = Math.floor(x), fr = x - k; o[i] = (buf[k] || 0) * (1 - fr) + (buf[k + 1] || 0) * fr; }
    return o;
  }
  function env(sig, a, n, hop) { const e = new Float32Array(n); for (let j = 0; j < n; j++) { let s = 0; const o = a + j * hop; for (let k = 0; k < hop; k++) { const v = sig[o + k] || 0; s += v * v; } e[j] = Math.sqrt(s / hop); } return e; }
  function ncc(a, b) { let sa = 0, sb = 0, n = a.length; for (let i = 0; i < n; i++) { sa += a[i]; sb += b[i]; } const ma = sa / n, mb = sb / n; let num = 0, da = 0, db = 0; for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; num += x * y; da += x * x; db += y * y; } return da && db ? num / Math.sqrt(da * db) : 0; }
  // locate captured snippet (at SR) in the reference near `around` seconds; returns content time of snippet[0]
  function locate(snip, around) {
    const hop = Math.round(SR / 100), n = Math.floor(snip.length / hop);
    if (n < 20) return null;
    const se = env(snip, 0, n, hop);
    const lo = Math.max(0, Math.round((around - 4) * SR)), hi = Math.min(ref.length - snip.length, Math.round((around + 4) * SR));
    let best = -2, bestPos = -1;
    for (let p = lo; p <= hi; p += hop) { const c = ncc(se, env(ref, p, n, hop)); if (c > best) { best = c; bestPos = p; } }
    if (bestPos < 0) return null;
    const L = Math.min(snip.length, Math.round(0.4 * SR)), W = Math.round(0.02 * SR);
    let fb = -2, fp = bestPos;
    for (let p = Math.max(0, bestPos - W); p <= Math.min(ref.length - L, bestPos + W); p++) { const c = ncc(snip.subarray(0, L), ref.subarray(p, p + L)); if (c > fb) { fb = c; fp = p; } }
    return { contentT: fp / SR, coarse: best, fine: fb };
  }
  async function capture(seconds) {
    rec = rec || []; const want = seconds * ctx.sampleRate;
    const tEnd = Date.now() + seconds * 1000 + 5000;
    while (rec.reduce((s, b) => s + b.data.length, 0) < want && Date.now() < tEnd) await sleep(50);
    const bufs = rec; rec = null;
    if (!bufs.length) return null;
    const all = new Float32Array(bufs.reduce((s, b) => s + b.data.length, 0)); let o = 0;
    for (const b of bufs) { all.set(b.data, o); o += b.data.length; }
    let i0 = 0; while (i0 < all.length && Math.abs(all[i0]) < 1e-6) i0++;   // first non-zero output sample
    let zeroRunMax = 0, run = 0;
    for (let i = i0; i < all.length; i++) { if (Math.abs(all[i]) < 1e-9) { run++; zeroRunMax = Math.max(zeroRunMax, run); } else run = 0; }
    const sig = toSR(all.subarray(i0), ctx.sampleRate);
    const starts = []; let acc = 0; for (const b of bufs) { starts.push(acc); acc += b.data.length; }
    const mediaAt = (k) => { let j = 0; while (j + 1 < starts.length && starts[j + 1] <= k) j++; return bufs[j].mediaT + (k - starts[j]) / ctx.sampleRate; };
    return { sig, raw: all, mediaAt, mediaT0: bufs[0].mediaT, blocks: bufs.length, leadingZeros: i0, zeroRunMaxS: zeroRunMax / ctx.sampleRate, captured: all.length };
  }
  async function seekTo(t) {
    audio.pause(); audio.currentTime = t;
    const ok = await waitEv(audio, 'seeked', 10000);
    return { ok, landing: audio.currentTime };
  }
  // landing measurement: content located 0.3 s into the audible output (skips any stale pre-seek audio);
  // delta = content time - element time at that sample (per-block currentTime, ~23 ms blocks). delta is a
  // per-engine constant (output latency) when landing is correct; it is calibrated on single-file controls.
  // continuity: a second snippet 0.6 s later must advance by 0.6 s of content.
  async function playMeasure(seconds, around) {
    rec = [];
    await play();
    const c = await capture(Math.max(seconds, 2.5));    // leading zeros + 0.3 s + two 0.5 s snippets 0.6 s apart
    audio.pause();
    if (!c || !c.sig.length) return { content: 'NO_AUDIO_CAPTURED' };
    if (c.leadingZeros >= c.captured - 10) return { content: 'SILENT_CAPTURE' };
    const k1 = c.leadingZeros + Math.round(0.3 * ctx.sampleRate), k2 = k1 + Math.round(0.6 * ctx.sampleRate), L = Math.round(0.5 * SR);
    const s1 = toSR(c.raw.subarray(k1, k1 + Math.round(0.5 * ctx.sampleRate)), ctx.sampleRate), s2 = toSR(c.raw.subarray(k2, k2 + Math.round(0.5 * ctx.sampleRate)), ctx.sampleRate);
    if (s1.length < L * 0.9 || s2.length < L * 0.9) return { content: 'SHORT_CAPTURE' };
    const a = locate(s1, around + 0.3), b = locate(s2, around + 0.9);
    if (!a || !b) return { content: 'NOT_LOCATED' };
    const conf = Math.min(a.fine, b.fine);
    return { content: conf >= 0.6 ? 'LOCATED' : 'LOW_CONFIDENCE', ncc: +conf.toFixed(3),
      delta: +(a.contentT - c.mediaAt(k1)).toFixed(4), continuityErrS: +((b.contentT - a.contentT) - 0.6).toFixed(4), contentT: +a.contentT.toFixed(4) };
  }

  out.seeks = [];
  const fwd = [...f.seekTargets].sort((a, b) => a - b), passes = f.repeat ? [['forward', fwd], ['backward', [...fwd].reverse()], ['forward2', fwd]] : [['forward', fwd]];
  let first = true;
  for (const [dir, list] of passes) {
    for (const t of list) {
      const s = await seekTo(t);
      const m = s.ok ? await playMeasure(1.2, s.landing) : { content: 'SEEK_TIMEOUT' };
      out.seeks.push({ target: t, direction: dir, state: first ? 'cold' : 'warm', ...s, ...m });
      first = false;
    }
  }
  out.boundaries = [];
  for (const b of f.boundaries) {
    const s = await seekTo(Math.max(0, b - 2.5));
    const times = []; rec = [];
    const tick = setInterval(() => times.push(audio.currentTime), 100);
    await play();
    const c = await capture(4.2);
    clearInterval(tick); audio.pause();
    let r = { boundary: b, seekOk: s.ok, landing: s.landing };
    if (c && c.sig.length > 3.8 * SR) {
      const ia = Math.round(0.3 * SR), ib = Math.round(3.1 * SR), L = Math.round(0.6 * SR);
      const A = locate(c.sig.subarray(ia, ia + L), s.landing + 0.3), B = locate(c.sig.subarray(ib, ib + L), s.landing + 3.1);
      if (A && B) {
        r.before = { contentT: +A.contentT.toFixed(4), ncc: +A.fine.toFixed(3) };
        r.after = { contentT: +B.contentT.toFixed(4), ncc: +B.fine.toFixed(3) };
        r.shiftAcrossBoundaryS = +((B.contentT - A.contentT) - (ib - ia) / SR).toFixed(4);   // + = content skipped, - = inserted output
        r.deltaBefore = +(A.contentT - c.mediaAt(c.leadingZeros + ia)).toFixed(4); r.deltaAfter = +(B.contentT - c.mediaAt(c.leadingZeros + ib)).toFixed(4);
        r.crossedByContent = B.contentT > b;
      } else r.content = 'NOT_LOCATED';
      r.zeroRunMaxS = +c.zeroRunMaxS.toFixed(4);
    } else r.content = 'NO_AUDIO_CAPTURED';
    let maxStep = 0, stall = 0;
    for (let i = 1; i < times.length; i++) { const d = times[i] - times[i - 1]; maxStep = Math.max(maxStep, d); if (d < 0.01) stall++; }
    r.maxStepS = +maxStep.toFixed(3); r.stalledTicks = stall;
    out.boundaries.push(r);
  }
  // 2x playback across the first boundary with CONTENT evidence: pitch preservation off, so the output is the
  // reference resampled at 2x; the capture is stretched back x2 and located in the reference.
  if (f.boundaries.length) {
    const b = f.boundaries[0];
    for (const k of ['preservesPitch', 'mozPreservesPitch', 'webkitPreservesPitch']) { try { audio[k] = false; } catch (e) { /* ignore */ } }
    const s = await seekTo(Math.max(0, b - 3)); audio.playbackRate = 2; rec = [];
    await play();
    const c = await capture(2.6);
    audio.pause(); audio.playbackRate = 1;
    for (const k of ['preservesPitch', 'mozPreservesPitch', 'webkitPreservesPitch']) { try { audio[k] = true; } catch (e) { /* ignore */ } }
    const r = { seekOk: s.ok };
    if (c && c.raw.length > 2.2 * ctx.sampleRate) {
      const stretch = (sig) => { const o = new Float32Array(sig.length * 2); for (let i = 0; i < o.length; i++) { const x = i / 2, k = Math.floor(x), fr = x - k; o[i] = (sig[k] || 0) * (1 - fr) + (sig[k + 1] || 0) * fr; } return o; };
      const k1 = c.leadingZeros + Math.round(0.3 * ctx.sampleRate), k2 = k1 + Math.round(1.2 * ctx.sampleRate), L = Math.round(0.4 * ctx.sampleRate);
      const A = locate(toSR(stretch(c.raw.subarray(k1, k1 + L)), ctx.sampleRate), s.landing + 0.6), B = locate(toSR(stretch(c.raw.subarray(k2, k2 + L)), ctx.sampleRate), s.landing + 3.0);
      if (A && B) Object.assign(r, { nccA: +A.fine.toFixed(3), nccB: +B.fine.toFixed(3), contentAdvanceS: +(B.contentT - A.contentT).toFixed(4),
        expectedAdvanceS: +(2 * 1.2).toFixed(4), crossedByContent: B.contentT > b, rateErrS: +((B.contentT - A.contentT) - 2.4).toFixed(4) });
      else r.content = 'NOT_LOCATED';
    } else r.content = 'NO_AUDIO_CAPTURED';
    out.rate2x = r;
  }
  // beginning
  { const s = await seekTo(0); const m = await playMeasure(1.2, 0.3); out.beginning = { ...s, ...m }; }
  // end behaviour
  {
    const D = f.refDuration; const s = await seekTo(Math.max(0, D - 2.5)); const evBefore = events.length;
    let restart = false, last = audio.currentTime; const watch = setInterval(() => { const c = audio.currentTime; if (c + 1 < last) restart = true; last = c; }, 50);
    await play();
    const ended = await waitEv(audio, 'ended', 8000);
    clearInterval(watch);
    out.end = { seekOk: s.ok, ended, endedAt: audio.currentTime, prematureEnded: ended && audio.currentTime < D - 0.5, restartDetected: restart, eventsSince: events.slice(evBefore) };
  }
  out.events = events.slice(0, 40);
  try { ctx.close(); } catch (e) { /* ignore */ }
  audio.removeAttribute('src'); audio.load();
  return out;
}
