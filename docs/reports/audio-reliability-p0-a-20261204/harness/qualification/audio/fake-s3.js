'use strict';
// NEM-027 A.1 qualification only. Minimal path-style S3 stand-in serving /fx files for
// bucket "audio" (keys "books/<file>"). Ignores auth. Behaviour is chosen per key so the
// diagnostic's transport hardening can be exercised:
//   06-*  206 with a wrong Content-Range start      06b-* 206 without Content-Range
//   07-*  ignores Range: 200 with the full (40 MB) body
//   09-*  HEAD normal, GET never answers (timeout)  missing file -> 404 NoSuchKey
// Every response is logged to <log> as one JSON line (method, key, range, status, bytesSent).
const http = require('http');
const fs = require('fs');
const path = require('path');
const [, , dir, port, log] = process.argv;
const out = fs.createWriteStream(log, { flags: 'a' });
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  const m = /^\/audio\/books\/([^/]+)$/.exec(u);
  const rec = { method: req.method, key: m ? m[1] : u, range: req.headers.range || null, status: 0, bytesSent: 0 };
  const done = () => out.write(JSON.stringify(rec) + '\n');
  const file = m && path.join(dir, m[1]);
  if (!m || !fs.existsSync(file)) {
    rec.status = 404; done();
    res.writeHead(404, { 'Content-Type': 'application/xml' });
    return res.end(req.method === 'HEAD' ? undefined : '<?xml version="1.0"?><Error><Code>NoSuchKey</Code><Message>x</Message></Error>');
  }
  const size = fs.statSync(file).size;
  const name = m[1];
  const common = { 'Content-Type': 'audio/mpeg', 'Accept-Ranges': 'bytes', ETag: '"q"', 'Last-Modified': new Date(0).toUTCString() };
  if (req.method === 'HEAD') {
    rec.status = 200; done();
    res.writeHead(200, { ...common, 'Content-Length': size });
    return res.end();
  }
  if (name.startsWith('09-')) { rec.status = 'hang'; done(); return; } // never answer
  const send = (status, headers, start, end) => {
    rec.status = status;
    res.writeHead(status, { ...common, ...headers });
    const s = fs.createReadStream(file, { start, end });
    s.on('data', (c) => { rec.bytesSent += c.length; });
    res.on('close', () => { s.destroy(); done(); });
    s.pipe(res);
  };
  if (name.startsWith('07-')) return send(200, { 'Content-Length': size }, 0, size - 1);
  const r = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '');
  if (!r) return send(200, { 'Content-Length': size }, 0, size - 1);
  const a = Number(r[1]);
  const b = Math.min(Number(r[2]), size - 1);
  if (a >= size) { rec.status = 416; done(); res.writeHead(416); return res.end(); }
  const headers = { 'Content-Length': b - a + 1, 'Content-Range': `bytes ${a}-${b}/${size}` };
  if (name.startsWith('06b-')) delete headers['Content-Range'];
  else if (name.startsWith('06-')) headers['Content-Range'] = `bytes ${a + 1}-${b}/${size}`;
  send(206, headers, a, b);
});
server.listen(Number(port), '127.0.0.1');
