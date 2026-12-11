// NEM-027 E-1A-I1, adapted from E-1A-S1: real-engine qualification of the seek controller with the web adapter.
// Runs the shipped TypeScript (transpiled, unmodified) in a real browser against a local audio server.
// Logical behaviour only: it does NOT measure where decoded audio lands.
// usage: node engine-qualify.mjs <playwright-core dir> <typescript dir> <playback src dir> <audio dir> <engine> <out.json>
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';

const [pwDir, tsDir, src, audioDir, engine, outFile] = process.argv.slice(2);
const require = createRequire(import.meta.url);
const pw = require(pwDir);
const ts = require(tsDir);

const modules = {};
for (const f of ['../reader-navigation', 'contracts', 'compatibility', 'seek-controller', 'web-media-adapter']) {
  const code = ts.transpileModule(fs.readFileSync(path.join(src, `${f}.ts`), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.ES2020, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  modules[`/${path.basename(f)}.js`] = code.replace(/from '\.\.?\/([\w-]+)'/g, "from './$1.js'");
}
modules['/scenarios.js'] = fs.readFileSync(new URL('./scenarios.js', import.meta.url), 'utf8');

// ── local server: ranges, plus faults selected by query string ──
const open = new Map(); // id -> sockets currently serving that id
const requests = [];
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/') return res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>q</title><body>');
  if (modules[url.pathname]) return res.writeHead(200, { 'content-type': 'text/javascript' }).end(modules[url.pathname]);
  if (url.pathname === '/open') return res.writeHead(200).end(String(open.get(url.searchParams.get('id')) ?? 0));
  const file = path.join(audioDir, path.basename(url.pathname));
  if (!fs.existsSync(file)) return res.writeHead(404).end();
  const id = url.searchParams.get('id') ?? '';
  requests.push({ id, range: req.headers.range ?? null });
  if (url.searchParams.has('fail')) return res.writeHead(500).end();
  const size = fs.statSync(file).size;
  const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '');
  const start = m ? Number(m[1]) : 0;
  const end = m && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  res.writeHead(m ? 206 : 200, {
    'content-type': file.endsWith('.wav') ? 'audio/wav' : 'audio/mpeg', 'accept-ranges': 'bytes', 'cache-control': 'no-store',
    'content-length': end - start + 1, ...(m ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}),
  });
  open.set(id, (open.get(id) ?? 0) + 1);
  res.on('close', () => open.set(id, open.get(id) - 1));
  const stallAt = Number(url.searchParams.get('stallAt') ?? Infinity); // byte offset where data stops
  const stallMs = Number(url.searchParams.get('stallMs') ?? 0);        // 0 = for ever
  const fd = fs.openSync(file, 'r');
  let at = start;
  let held = false;
  const pump = () => {
    if (res.destroyed) return fs.closeSync(fd);
    if (at > end) { fs.closeSync(fd); return res.end(); }
    if (at >= stallAt && !held) {
      held = true;
      if (stallMs) setTimeout(pump, stallMs);
      return;
    }
    const limit = held ? end + 1 : Math.min(end + 1, Math.max(at + 1, stallAt));
    const buf = Buffer.alloc(Math.min(32768, limit - at));
    fs.readSync(fd, buf, 0, buf.length, at);
    at += buf.length;
    if (res.write(buf)) setImmediate(pump);
    else res.once('drain', pump);
  };
  pump();
});
await new Promise((r) => server.listen(8080, '127.0.0.1', r));

const browser = await {
  chromium: () => pw.chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }),
  firefox: () => pw.firefox.launch({ firefoxUserPrefs: { 'media.autoplay.default': 0, 'media.autoplay.blocking_policy': 0 } }),
  webkit: () => pw.webkit.launch(),
}[engine]();
const result = { engine, version: browser.version(), startedAt: new Date().toISOString(), scenarios: [] };
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const names = await (async () => {
  const p = await browser.newPage();
  await p.goto('http://127.0.0.1:8080/');
  const n = await p.evaluate(async () => Object.keys((await import('/scenarios.js')).scenarios));
  result.userAgent = await p.evaluate(() => navigator.userAgent);
  result.capabilities = await p.evaluate(async () => {
    const a = new Audio('/tone60.mp3?id=probe');
    a.volume = 0.01;
    const t0 = performance.now();
    const played = await Promise.race([a.play().then(() => 'resolved', (e) => e.name), new Promise((r) => setTimeout(() => r('no answer in 8 s'), 8000))]);
    await new Promise((r) => setTimeout(r, 1500));
    const out = { play: played, ms: Math.round(performance.now() - t0), advanced: a.currentTime, mp3: a.canPlayType('audio/mpeg'), mediaSession: 'mediaSession' in navigator };
    a.pause(); a.removeAttribute('src'); a.load();
    return out;
  });
  await p.close();
  return n;
})();
console.error(engine, result.version, JSON.stringify(result.capabilities));
if (!(result.capabilities.advanced > 0.5)) result.blocked = 'engine does not advance playback in this environment';
else {
  for (const name of names) {
    if (only && !only.test(name)) continue;
    const page = await browser.newPage();
    await page.goto('http://127.0.0.1:8080/');
    const t0 = Date.now();
    let r;
    try {
      r = await Promise.race([
        page.evaluate(async (n) => (await import('/scenarios.js')).run(n), name),
        new Promise((_, rej) => setTimeout(() => rej(new Error('driver timeout')), 60000)),
      ]);
    } catch (e) {
      r = { checks: [], error: String(e).slice(0, 400) };
    }
    const pass = !r.error && r.checks.length > 0 && r.checks.every((c) => c.ok);
    result.scenarios.push({ name, pass, wallMs: Date.now() - t0, ...r });
    console.error(`${pass ? 'PASS' : 'FAIL'} ${name}${r.error ? ` ERROR ${r.error}` : ''}`);
    r.checks.filter((c) => !c.ok).forEach((c) => console.error('   ✕', c.what, JSON.stringify(c.got)));
    await page.close();
  }
}
fs.writeFileSync(outFile, JSON.stringify(result, null, 1));
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 10000))]);
process.exit(0);
