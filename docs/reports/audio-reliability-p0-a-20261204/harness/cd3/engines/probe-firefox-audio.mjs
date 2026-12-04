// NEM-027 C/D-3 — bounded probe: which Firefox prefs let an AudioContext run in the headless container (no audio device).
// No media, no network: about:blank only. usage: node probe-firefox-audio.mjs <playwright-core-dir>
const pw = await import(process.argv[2] + '/index.mjs').then((m) => m.default || m);
const base = { 'media.autoplay.default': 0, 'media.autoplay.block-webaudio': false, 'media.autoplay.blocking_policy': 0 };
const sets = {
  base: {},
  nullContext: { 'media.cubeb.force_null_context': true },
  noSandbox: { 'media.cubeb.sandbox': false },
  nullContextNoSandbox: { 'media.cubeb.force_null_context': true, 'media.cubeb.sandbox': false },
};
const out = {};
for (const [name, extra] of Object.entries(sets)) {
  const b = await pw.firefox.launch({ firefoxUserPrefs: { ...base, ...extra } });
  try {
    const p = await b.newPage();
    out[name] = await p.evaluate(async () => {
      const ctx = new AudioContext();
      const r = await Promise.race([ctx.resume().then(() => 'resolved'), new Promise((r) => setTimeout(() => r('timeout'), 4000))]);
      const t0 = ctx.currentTime; await new Promise((r) => setTimeout(r, 1000));
      return { resume: r, state: ctx.state, advancedS: +(ctx.currentTime - t0).toFixed(3) };
    });
  } catch (e) { out[name] = { error: String(e).slice(0, 120) }; }
  await b.close();
}
console.log(JSON.stringify({ version: (await pw.firefox.launch().then(async (b) => { const v = b.version(); await b.close(); return v; })), out }));
