// NEM-027 C/D-4 — bounded audio-environment probe (about:blank only, no media, no network).
// Measures whether an AudioContext starts and advances at real-time rate. usage: node probe-audio.mjs <pw-core> <engine> <label> [prefsJSON]
const pw = await import(process.argv[2] + '/index.mjs').then((m) => m.default || m);
const [, , , engine, label, prefs] = process.argv;
const opts = engine === 'firefox' ? { firefoxUserPrefs: { 'media.autoplay.default': 0, 'media.autoplay.block-webaudio': false, ...(prefs ? JSON.parse(prefs) : {}) } }
  : engine === 'chromium' ? { args: ['--autoplay-policy=no-user-gesture-required'] } : {};
const b = await pw[engine].launch(opts);
let r;
try {
  const p = await b.newPage();
  r = await Promise.race([p.evaluate(async () => {
    const ctx = new AudioContext();
    const res = await Promise.race([ctx.resume().then(() => 'resolved'), new Promise((x) => setTimeout(() => x('timeout'), 4000))]);
    const c0 = ctx.currentTime, w0 = performance.now(); await new Promise((x) => setTimeout(x, 3000));
    const rate = (ctx.currentTime - c0) / ((performance.now() - w0) / 1000);
    const ts = ctx.getOutputTimestamp ? ctx.getOutputTimestamp() : null;
    return { resume: res, state: ctx.state, sampleRate: ctx.sampleRate, baseLatency: ctx.baseLatency, outputLatency: ctx.outputLatency, clockRate: +rate.toFixed(4), outputTimestamp: ts && { contextTime: ts.contextTime, performanceTime: ts.performanceTime }, worklet: typeof AudioWorkletNode };
  }), new Promise((_, rej) => setTimeout(() => rej(new Error('probe timeout')), 20000))]);
} catch (e) { r = { error: String(e).slice(0, 160) }; }
await b.close();
console.log(JSON.stringify({ engine, label, version: b.version(), prefs: prefs ? JSON.parse(prefs) : null, ...r }));
