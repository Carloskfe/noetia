'use strict';
// NEM-027 C/D-2 qualification only. Path-style S3 stand-in for bucket "audio" (keys "books/<file>").
// Modes by file prefix: 07- ignores Range (200 full) | 09- GET never answers | 10- ETag changes after the
// first GET | 11- Content-Range total changes on the 2nd GET | 12- short body (closes early); else normal.
const http = require('http'), fs = require('fs'), path = require('path');
const [, , dirs, port, log] = process.argv;
const roots = dirs.split(',');
const out = fs.createWriteStream(log, { flags: 'a' });
const gets = {};
http.createServer((req, res) => {
  const m = /^\/audio\/books\/([^/?]+)/.exec(decodeURIComponent(req.url));
  const name = m && m[1];
  const file = name && roots.map((r) => path.join(r, name)).find((p) => fs.existsSync(p));
  const rec = { method: req.method, key: name, range: req.headers.range || null, status: 0, bytes: 0 };
  const done = () => out.write(JSON.stringify(rec) + '\n');
  if (!file) { rec.status = 404; done(); res.writeHead(404, { 'Content-Type': 'application/xml' }); return res.end(req.method === 'HEAD' ? undefined : '<Error><Code>NoSuchKey</Code></Error>'); }
  const size = fs.statSync(file).size;
  if (req.method === 'HEAD') { rec.status = 200; done(); res.writeHead(200, { 'Content-Length': size, ETag: '"e1"', 'Accept-Ranges': 'bytes' }); return res.end(); }
  gets[name] = (gets[name] || 0) + 1;
  if (name.startsWith('09-')) { rec.status = 'hang'; done(); return; }
  const r = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '');
  if (name.startsWith('07-') || !r) { rec.status = 200; res.writeHead(200, { 'Content-Length': size, ETag: '"e1"' }); const s = fs.createReadStream(file); s.on('data', (c) => { rec.bytes += c.length; }); res.on('close', done); return s.pipe(res); }
  const a = Number(r[1]), b = Math.min(Number(r[2]), size - 1);
  const etag = name.startsWith('10-') && gets[name] > 1 ? '"e2"' : '"e1"';
  const total = name.startsWith('11-') && gets[name] > 1 ? size + 1000 : size;
  rec.status = 206; res.writeHead(206, { 'Content-Length': b - a + 1, 'Content-Range': `bytes ${a}-${b}/${total}`, ETag: etag });
  const end = name.startsWith('12-') ? Math.max(a, b - 5000) : b;
  const s = fs.createReadStream(file, { start: a, end });
  s.on('data', (c) => { rec.bytes += c.length; });
  s.on('end', () => { if (name.startsWith('12-')) res.destroy(); });
  res.on('close', () => { s.destroy(); done(); });
  s.pipe(res);
}).listen(Number(port), '127.0.0.1');
