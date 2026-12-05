// NEM-027 C/D-2 §6.3 — HTTP Range qualification against the disposable local MinIO (no production).
// usage: node range.mjs <base-url> <local-staging-dir> <out.json> <file>...
import fs from 'node:fs';
import crypto from 'node:crypto';
const [base, dir, outFile, ...files] = process.argv.slice(2);
const res = { files: [] };
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
async function get(url, range) {
  const r = await fetch(url, { headers: range ? { Range: range } : {} });
  const body = Buffer.from(await r.arrayBuffer());
  return { status: r.status, cr: r.headers.get('content-range'), cl: Number(r.headers.get('content-length')), ar: r.headers.get('accept-ranges'), body };
}
for (const f of files) {
  const local = fs.readFileSync(`${dir}/${f}`), size = local.length, url = base + f, checks = [];
  const head = await fetch(url, { method: 'HEAD' });
  checks.push({ case: 'HEAD', pass: head.status === 200 && Number(head.headers.get('content-length')) === size, status: head.status });
  const cases = [['begin', 0, 99], ['middle', Math.floor(size / 2), Math.floor(size / 2) + 65535], ['end', size - 1000, size - 1], ['last-byte', size - 1, size - 1]];
  for (const [label, a, b] of cases) {
    const r = await get(url, `bytes=${a}-${b}`);
    const be = Math.min(b, size - 1);   // rev b: RFC 7233 clamps last-byte-pos to size-1 (small files)
    const exp = local.subarray(a, be + 1);
    checks.push({ case: label, pass: r.status === 206 && r.cr === `bytes ${a}-${be}/${size}` && r.cl === exp.length && r.body.equals(exp), status: r.status, cr: r.cr });
  }
  { const r = await get(url, 'bytes=-500'); const exp = local.subarray(size - 500); checks.push({ case: 'suffix-500', pass: r.status === 206 && r.cr === `bytes ${size - 500}-${size - 1}/${size}` && r.body.equals(exp), status: r.status, cr: r.cr }); }
  { const a = size - 200; const r = await get(url, `bytes=${a}-`); checks.push({ case: 'open-ended', pass: r.status === 206 && r.cr === `bytes ${a}-${size - 1}/${size}` && r.body.equals(local.subarray(a)), status: r.status, cr: r.cr }); }
  { const r = await get(url, `bytes=${size}-`); checks.push({ case: 'unsatisfiable-start-at-size', pass: r.status === 416, status: r.status, cr: r.cr }); }
  { const r = await get(url, `bytes=${size + 10}-${size + 20}`); checks.push({ case: 'unsatisfiable-beyond-eof', pass: r.status === 416, status: r.status }); }
  { const r = await get(url, `bytes=${size - 50}-${size + 5000}`); checks.push({ case: 'end-clamped', pass: r.status === 206 && r.cr === `bytes ${size - 50}-${size - 1}/${size}` && r.body.equals(local.subarray(size - 50)), status: r.status, cr: r.cr }); }
  // sequential seek-like ranges (deterministic pseudo-random offsets)
  let seqOk = true, x = 12345;
  for (let i = 0; i < 20; i++) { x = (x * 1103515245 + 12345) % 2147483648; const a = x % Math.max(1, size - 70000); const r = await get(url, `bytes=${a}-${a + 65535}`); seqOk = seqOk && r.status === 206 && r.body.equals(local.subarray(a, a + 65536)); }   // subarray clamps at EOF
  checks.push({ case: 'sequential-20', pass: seqOk });
  const offs = [0.1, 0.3, 0.5, 0.7, 0.9, 0.95, 0.2, 0.6].map((p) => Math.floor(p * Math.max(0, size - 70000)));
  const conc = await Promise.all(offs.map((a) => get(url, `bytes=${a}-${a + 65535}`)));
  checks.push({ case: 'concurrent-8', pass: conc.every((r, i) => r.status === 206 && r.body.equals(local.subarray(offs[i], offs[i] + 65536))) });
  { const r = await get(url); checks.push({ case: 'full-GET', pass: r.status === 200 && sha(r.body) === sha(local) }); }
  res.files.push({ file: f, size, checks, allPass: checks.every((c) => c.pass) });
}
fs.writeFileSync(outFile, JSON.stringify(res, null, 1));
console.log(res.files.map((f) => `${f.file} ${f.allPass ? 'PASS' : 'FAIL'}`).join('\n'));
