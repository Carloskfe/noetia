// ARP0-A scratch harness: does continuous playback cross the first chapter boundary (280.03 s)?
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
const [pwDir, mediaDir, ...files] = process.argv.slice(2); const pw = createRequire(import.meta.url)(pwDir);
const server = http.createServer((req, res) => {
  if (req.url === '/') { res.writeHead(200, {'Content-Type':'text/html'}); return res.end('<html></html>'); }
  const f = path.join(mediaDir, req.url.slice(1)); if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); } const size = fs.statSync(f).size; const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range||'');
  if (m) { const s = m[1]?+m[1]:size-+m[2]; const e = m[1]&&m[2]?Math.min(+m[2],size-1):size-1;
    res.writeHead(206,{'Content-Type':'audio/mpeg','Accept-Ranges':'bytes','Content-Length':e-s+1,'Content-Range':`bytes ${s}-${e}/${size}`}); return fs.createReadStream(f,{start:s,end:e}).pipe(res); }
  res.writeHead(200,{'Content-Type':'audio/mpeg','Accept-Ranges':'bytes','Content-Length':size}); fs.createReadStream(f).pipe(res); });
await new Promise(r => server.listen(8766,'127.0.0.1',r));
const out = {};
for (const name of ['chromium','firefox','webkit']) {
  const b = await pw[name].launch({ args: name==='chromium'?['--autoplay-policy=no-user-gesture-required']:[], firefoxUserPrefs: name==='firefox'?{'media.autoplay.default':0,'media.autoplay.blocking_policy':0}:undefined });
  out[name] = [];
  for (const file of files) {
    const p = await b.newPage(); await p.goto('http://127.0.0.1:8766/');
    out[name].push(await p.evaluate(async (file) => {
      const a = new Audio(); a.muted = true; a.preload = 'auto';
      const once = (n, ms=15000) => new Promise(r => { const t=setTimeout(()=>r('timeout'),ms); a.addEventListener(n,()=>{clearTimeout(t);r('ok')},{once:true}); });
      let ended = false; a.addEventListener('ended', () => { ended = true; });
      const lm = once('loadedmetadata'); a.src = '/' + file; await lm;
      const sk = once('seeked'); a.currentTime = 275; await sk;
      try { await a.play(); } catch (e) { return { file, playError: String(e) }; }
      const samples = []; for (let i = 0; i < 10; i++) { await new Promise(r => setTimeout(r, 1000)); samples.push(+a.currentTime.toFixed(2)); }
      return { file, duration: +a.duration.toFixed(2), samples, ended, paused: a.paused };
    }, file));
    await p.close();
  }
  await b.close();
}
server.close(); console.log(JSON.stringify(out));
