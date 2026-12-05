// ARP0-A diagnostic harness (scratch only; never part of the app).
// Serves local media with HTTP Range support and probes <audio> duration/seek
// behaviour in Chromium, Firefox and WebKit via an existing playwright-core.
// Usage (inside mcr.microsoft.com/playwright:v1.59.1-noble, --network none):
//   node audio-probe.mjs <playwright-core dir> <media dir> <file>...
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const [pwDir, mediaDir, ...files] = process.argv.slice(2);
const require = createRequire(import.meta.url);
const pw = require(pwDir);

const reqLog = [];
const server = http.createServer((req, res) => {
  if (req.url === '/' ) { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<html><body></body></html>'); }
  const f = path.join(mediaDir, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, ''));
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  const size = fs.statSync(f).size;
  const range = req.headers.range;
  reqLog.push({ file: path.basename(f), range: range ?? null });
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    let start = m[1] ? parseInt(m[1], 10) : size - parseInt(m[2], 10);
    let end = m[1] && m[2] ? parseInt(m[2], 10) : size - 1;
    end = Math.min(end, size - 1);
    res.writeHead(206, { 'Content-Type': 'audio/mpeg', 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${size}` });
    return fs.createReadStream(f, { start, end }).pipe(res);
  }
  res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Accept-Ranges': 'bytes', 'Content-Length': size });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(8765, '127.0.0.1', r));

const TARGETS = [10, 270, 300, 600, 900, 985];

async function probe(page, file) {
  return page.evaluate(async ({ file, TARGETS }) => {
    const a = new Audio();
    a.preload = 'metadata';
    a.muted = true;
    const ev = (name, ms = 15000) => new Promise((res) => {
      const t = setTimeout(() => res('timeout'), ms);
      a.addEventListener(name, () => { clearTimeout(t); res('ok'); }, { once: true });
    });
    const out = { file, err: null };
    const meta = ev('loadedmetadata');
    a.src = `/${file}`;
    out.loadedmetadata = await meta;
    out.durationAtMetadata = a.duration;
    out.seeks = [];
    for (const t of TARGETS) {
      const s = ev('seeked', 15000);
      a.currentTime = t;
      const r = await s;
      out.seeks.push({ target: t, seeked: r, currentTime: +a.currentTime.toFixed(3), duration: +a.duration.toFixed(3), readyState: a.readyState });
    }
    // try to play briefly from 900 s and see if time advances
    try {
      const s = ev('seeked'); a.currentTime = 900; await s;
      await a.play();
      const t0 = a.currentTime; await new Promise((r) => setTimeout(r, 1500));
      out.playFrom900 = { t0: +t0.toFixed(3), t1: +a.currentTime.toFixed(3), paused: a.paused, ended: a.ended };
      a.pause();
    } catch (e) { out.playFrom900 = { error: String(e) }; }
    out.durationFinal = a.duration;
    if (a.error) out.err = { code: a.error.code, message: a.error.message };
    return out;
  }, { file, TARGETS });
}

const results = {};
for (const name of ['chromium', 'firefox', 'webkit']) {
  const browser = await pw[name].launch({ args: name === 'chromium' ? ['--autoplay-policy=no-user-gesture-required'] : [] ,
    firefoxUserPrefs: name === 'firefox' ? { 'media.autoplay.default': 0, 'media.autoplay.blocking_policy': 0 } : undefined });
  results[name] = { version: browser.version(), files: [] };
  for (const file of files) {
    const page = await browser.newPage();
    await page.goto('http://127.0.0.1:8765/');
    try { results[name].files.push(await probe(page, file)); }
    catch (e) { results[name].files.push({ file, harnessError: String(e).slice(0, 300) }); }
    await page.close();
  }
  await browser.close();
}
server.close();
const rangeReqs = reqLog.filter((r) => r.range).length;
console.log(JSON.stringify({ results, http: { requests: reqLog.length, withRange: rangeReqs } }, null, 1));
