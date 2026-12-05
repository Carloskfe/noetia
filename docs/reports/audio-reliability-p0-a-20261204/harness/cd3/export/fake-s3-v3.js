'use strict';
// NEM-027 C/D-3 qualification only. S3 stand-in (bucket "audio", keys "books/<file>") over one or more dirs.
// ETag = first 32 hex of sha256(content), cached by (size, mtime) -> a same-size replacement changes the ETag.
// If-Match honoured (412). Modes by prefix: 07- ignores Range | 09- GET never answers | 12- body cut early |
// 13- no ETag header | 14- body throttled (~64 KiB/s).
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const [, , dirs, port, log] = process.argv;
const roots = dirs.split(','); const out = fs.createWriteStream(log, { flags: 'a' }); const cache = {};
function etag(file) {
  const st = fs.statSync(file); const k = `${file}|${st.size}|${st.mtimeMs}`;
  if (!cache[k]) { const h = crypto.createHash('sha256'); const fd = fs.openSync(file, 'r'); const b = Buffer.alloc(1 << 20); let n;
    while ((n = fs.readSync(fd, b, 0, b.length, null)) > 0) h.update(b.subarray(0, n)); fs.closeSync(fd); cache[k] = `"${h.digest('hex').slice(0, 32)}"`; }
  return cache[k];
}
http.createServer((req, res) => {
  const m = /^\/audio\/books\/([^/?]+)/.exec(decodeURIComponent(req.url)); const name = m && m[1];
  const file = name && roots.map((r) => path.join(r, name)).find((p) => fs.existsSync(p));
  const rec = { method: req.method, key: name, range: req.headers.range || null, ifMatch: req.headers['if-match'] || null, status: 0, bytes: 0 };
  const done = () => out.write(JSON.stringify(rec) + '\n');
  if (!file) { rec.status = 404; done(); res.writeHead(404, { 'Content-Type': 'application/xml' }); return res.end(req.method === 'HEAD' ? undefined : '<Error><Code>NoSuchKey</Code></Error>'); }
  const st = fs.statSync(file), size = st.size, et = etag(file);
  const base = { 'Last-Modified': new Date(Math.floor(st.mtimeMs / 1000) * 1000).toUTCString() };
  if (!name.startsWith('13-')) base.ETag = et;
  if (req.method === 'HEAD') { rec.status = 200; done(); res.writeHead(200, { ...base, 'Content-Length': size }); return res.end(); }
  if (req.headers['if-match'] && req.headers['if-match'] !== et) { rec.status = 412; done(); res.writeHead(412, { 'Content-Type': 'application/xml' }); return res.end('<Error><Code>PreconditionFailed</Code></Error>'); }
  if (name.startsWith('09-')) { rec.status = 'hang'; done(); return; }
  const r = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '');
  if (name.startsWith('07-') || !r) { rec.status = 200; res.writeHead(200, { ...base, 'Content-Length': size }); const s = fs.createReadStream(file); res.on('close', done); return s.pipe(res); }
  const a = Number(r[1]), b = Math.min(Number(r[2]), size - 1);
  rec.status = 206; res.writeHead(206, { ...base, 'Content-Length': b - a + 1, 'Content-Range': `bytes ${a}-${b}/${size}` });
  const s = fs.createReadStream(file, { start: a, end: name.startsWith('12-') ? Math.max(a, b - 5000) : b, highWaterMark: name.startsWith('14-') ? 16384 : 65536 });
  res.on('close', () => { s.destroy(); done(); });
  if (name.startsWith('14-')) {
    // run-2 fix: throttle WITHOUT pipe() (pipe re-resumed the paused stream on 'drain', so run 1 was not throttled)
    s.on('data', (c) => { rec.bytes += c.length; s.pause(); res.write(c); setTimeout(() => s.resume(), 250); });
    s.on('end', () => res.end());
    return;
  }
  s.on('data', (c) => { rec.bytes += c.length; });
  s.on('end', () => { if (name.startsWith('12-')) res.destroy(); });
  s.pipe(res);
}).listen(Number(port), '127.0.0.1');
