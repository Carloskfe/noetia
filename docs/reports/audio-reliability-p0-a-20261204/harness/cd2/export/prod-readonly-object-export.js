'use strict';
/*
 * NEM-027 C/D-2 — whole-object export for the Tier 1 C fixtures. READ-ONLY. FAIL-CLOSED.
 * NOT AUTHORIZED FOR PRODUCTION EXECUTION. Operator-executed only after PA review and a PO instruction.
 * Self-contained (piped to `node -` inside the api container, like the P-1 and identity tools).
 *
 * Allowlist (two layers, both required):
 *   1. built-in TITLE_ALLOWLIST: (title, language) pairs of the Tier 1 books; the DB row must match;
 *   2. explicit --allow <bookId>:<expectedBytes> arguments whose canonical digest must equal
 *      --allowlist-sha256 (published by the PA with the commands). One --book-id per run.
 * Modes:
 *   --plan    HEAD only: prints title, book id, key fingerprint, object size, ETag fingerprint. No body.
 *   --export  requires --expect-bytes == allowlisted bytes == HEAD size; streams the object to STDOUT with
 *             ranged GETs (backpressure; bounded memory), SHA-256 computed incrementally; verifies every
 *             response (206, exact Content-Range incl. total, Content-Length, unchanged ETag), the final
 *             byte count, and a final HEAD (size/ETag unchanged). The JSON summary goes to STDERR.
 * Limits: --chunk-bytes (default 8 MiB, 1 MiB..16 MiB), --max-bytes (<= 700,000,000; >= object size),
 *   --max-requests, --request-timeout-ms, --connect-timeout-ms, --deadline-ms.
 * Never prints keys, URLs, credentials or environment values. Exit: 0 complete · 2 usage/allowlist · 3 failed.
 */
const crypto = require('crypto');
const BUCKET = 'audio';
const TITLE_ALLOWLIST = [['Ephesians', 'en'], ['Marianela', 'es'], ['James', 'en']];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LIMITS = {
  '--chunk-bytes': ['chunkBytes', 8388608, 1048576, 16777216], '--max-bytes': ['maxBytes', 0, 1, 700000000],
  '--max-requests': ['maxRequests', 0, 2, 2000], '--request-timeout-ms': ['requestTimeoutMs', 30000, 1000, 120000],
  '--connect-timeout-ms': ['connectTimeoutMs', 5000, 500, 30000], '--deadline-ms': ['deadlineMs', 900000, 5000, 3600000],
  '--expect-bytes': ['expectBytes', -1, 1, 700000000],
};
class UsageError extends Error {}
class Fail extends Error { constructor(code) { super(code); this.code = code; } }

function canonicalDigest(allow) {
  const lines = allow.map((a) => `${a.id}:${a.bytes}`).sort().join('\n');
  return crypto.createHash('sha256').update(lines).digest('hex');
}

function parseArgs(argv) {
  const o = { allow: [], mode: null };
  for (const [, [k, d]] of Object.entries(LIMITS)) o[k] = d;
  for (let i = 0; i < argv.length; i++) {
    const f = argv[i], v = argv[i + 1];
    if (f === '--plan' || f === '--export') { if (o.mode) throw new UsageError('one mode only'); o.mode = f.slice(2); continue; }
    if (f === '--book-id') { if (!v || !UUID_RE.test(v)) throw new UsageError('--book-id needs a lowercase UUID'); o.bookId = v; i++; continue; }
    if (f === '--allowlist-sha256') { if (!/^[0-9a-f]{64}$/.test(v || '')) throw new UsageError('--allowlist-sha256 needs 64 hex'); o.digest = v; i++; continue; }
    if (f === '--allow') {
      const m = /^([0-9a-f-]{36}):(\d+)$/.exec(v || '');
      if (!m || !UUID_RE.test(m[1])) throw new UsageError('--allow needs <uuid>:<bytes>');
      if (o.allow.length >= 3) throw new UsageError('at most 3 --allow entries'); o.allow.push({ id: m[1], bytes: Number(m[2]) }); i++; continue;
    }
    const s = LIMITS[f];
    if (!s) throw new UsageError(`unknown argument ${JSON.stringify(String(f).slice(0, 40))}`);
    if (!/^\d+$/.test(v || '')) throw new UsageError(`${f} needs an integer`);
    const n = Number(v); if (n < s[2] || n > s[3]) throw new UsageError(`${f} must be between ${s[2]} and ${s[3]}`);
    o[s[0]] = n; i++;
  }
  if (!o.mode) throw new UsageError('--plan or --export is required');
  if (!o.bookId) throw new UsageError('--book-id is required');
  if (!o.allow.length || !o.digest) throw new UsageError('--allow and --allowlist-sha256 are required');
  if (canonicalDigest(o.allow) !== o.digest) throw new UsageError('allowlist digest mismatch');
  o.entry = o.allow.find((a) => a.id === o.bookId);
  if (!o.entry) throw new UsageError('book id not in the allowlist');
  if (o.mode === 'export') {
    if (o.expectBytes < 0) throw new UsageError('--export needs --expect-bytes');
    if (o.expectBytes !== o.entry.bytes) throw new UsageError('--expect-bytes differs from the allowlisted size');
    if (!o.maxBytes) o.maxBytes = o.expectBytes;
    if (o.maxBytes < o.expectBytes) throw new UsageError('--max-bytes below the object size');
    const need = Math.ceil(o.expectBytes / o.chunkBytes) + 2;
    if (!o.maxRequests) o.maxRequests = need;
    if (o.maxRequests < need) throw new UsageError(`--max-requests below the ${need} needed`);
  }
  return o;
}

const fp = (s) => crypto.createHash('sha256').update(String(s)).digest('hex').slice(0, 12);
function errCode(e) {
  if (e instanceof Fail) return e.code;
  const st = e && e.$metadata && e.$metadata.httpStatusCode;
  const name = (e && typeof e.name === 'string' ? e.name : 'Error').replace(/[^A-Za-z0-9_]/g, '').slice(0, 40);
  if (name === 'AbortError' || name === 'TimeoutError') return 'timeout';
  if (st === 404 || name === 'NoSuchKey' || name === 'NotFound') return 'missing_object';
  if (st === 403 || name === 'AccessDenied') return 'access_denied';
  if (e && typeof e.code === 'string' && /^E[A-Z_]{2,30}$/.test(e.code)) return `network_${e.code}`;
  if (e && typeof e.code === 'string' && /^[0-9A-Z]{5}$/.test(e.code)) return `pg_sqlstate_${e.code}`;
  return `error_${name}${st ? `_${st}` : ''}`;
}

async function lookup(pg, id) {
  const db = new pg.Client({ host: process.env.DB_HOST || 'db', port: parseInt(process.env.DB_PORT || '5432', 10), user: process.env.DB_USER || 'noetia',
    password: process.env.DB_PASS, database: process.env.DB_NAME || 'noetia', application_name: 'nem027-cd2-object-export',
    connectionTimeoutMillis: 5000, statement_timeout: 10000, query_timeout: 15000, options: '-c default_transaction_read_only=on -c lock_timeout=2000' });
  await db.connect();
  try {
    await db.query('BEGIN TRANSACTION READ ONLY');
    const r = (await db.query('SELECT id, title, language, "audioStreamKey" AS k FROM books WHERE id = $1::uuid', [id])).rows;
    await db.query('ROLLBACK');
    return r[0] || null;
  } finally { await db.end().catch(() => {}); }
}

async function withTimeout(fn, ms) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms);
  try { return await fn(ac.signal); } finally { clearTimeout(t); }
}

function writeOut(buf) {
  return new Promise((res, rej) => {
    const ok = process.stdout.write(buf, (e) => (e ? rej(new Fail('stdout_write_failed')) : null));
    if (ok) res(); else process.stdout.once('drain', res);
  });
}

async function main(argv) {
  const t0 = Date.now();
  let o;
  try { o = parseArgs(argv); } catch (e) {
    if (e instanceof UsageError) { process.stderr.write(JSON.stringify({ status: 'refused', reason: e.message }) + '\n'); return 2; }
    throw e;
  }
  const sdk = require('@aws-sdk/client-s3'); const pg = require('pg');
  const left = () => o.deadlineMs - (Date.now() - t0);
  const summary = { tool: 'NEM-027-CD2-object-export', readOnly: true, mode: o.mode, bookId: o.bookId, requests: 0, bytes: 0 };
  let s3;
  try {
    const row = await lookup(pg, o.bookId);
    if (!row) throw new Fail('book_not_found');
    if (!TITLE_ALLOWLIST.some(([t, l]) => t === row.title && l === row.language)) throw new Fail('title_language_not_allowlisted');
    if (!row.k || /^https?:/i.test(row.k)) throw new Fail('no_object_key');
    Object.assign(summary, { title: row.title, language: row.language, keyFingerprint: fp(row.k) });
    const ssl = process.env.MINIO_USE_SSL === 'true';
    s3 = new sdk.S3Client({ endpoint: `${ssl ? 'https' : 'http'}://${process.env.MINIO_ENDPOINT || 'storage'}:${parseInt(process.env.MINIO_PORT || '9000', 10)}`,
      region: 'us-east-1', forcePathStyle: true, maxAttempts: 1,
      credentials: { accessKeyId: process.env.MINIO_ACCESS_KEY || 'minioadmin', secretAccessKey: process.env.MINIO_SECRET_KEY || 'minioadmin' },
      requestHandler: { connectionTimeout: o.connectTimeoutMs, requestTimeout: o.requestTimeoutMs },
      requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED', logger: { trace() {}, debug() {}, info() {}, warn() {}, error() {} } });
    const head = async () => { summary.requests++; return withTimeout((signal) => s3.send(new sdk.HeadObjectCommand({ Bucket: BUCKET, Key: row.k }), { abortSignal: signal }), Math.min(o.requestTimeoutMs, left())); };
    const h = await head();
    const size = h.ContentLength, etag = h.ETag;
    if (!Number.isSafeInteger(size) || size <= 0) throw new Fail('bad_content_length');
    Object.assign(summary, { objectBytes: size, etagFingerprint: fp(etag), allowlistedBytes: o.entry.bytes, sizeMatchesAllowlist: size === o.entry.bytes });
    if (o.mode === 'plan') { summary.status = 'planned'; summary.durationMs = Date.now() - t0; process.stderr.write(JSON.stringify(summary) + '\n'); return 0; }
    if (size !== o.expectBytes) throw new Fail('size_differs_from_expected');
    if (size > o.maxBytes) throw new Fail('size_exceeds_max_bytes');
    const hash = crypto.createHash('sha256');
    for (let start = 0; start < size;) {
      if (left() <= 0) throw new Fail('deadline');
      if (summary.requests >= o.maxRequests) throw new Fail('max_requests');
      const end = Math.min(size, start + o.chunkBytes) - 1, want = end - start + 1;
      summary.requests++;
      await withTimeout(async (signal) => {
        const r = await s3.send(new sdk.GetObjectCommand({ Bucket: BUCKET, Key: row.k, Range: `bytes=${start}-${end}` }), { abortSignal: signal });
        try {
          if ((r.$metadata && r.$metadata.httpStatusCode) !== 206) throw new Fail(`range_not_honoured_${r.$metadata && r.$metadata.httpStatusCode}`);
          if (r.ContentRange !== `bytes ${start}-${end}/${size}`) throw new Fail(/\/(\d+)$/.test(r.ContentRange || '') && Number(/\/(\d+)$/.exec(r.ContentRange)[1]) !== size ? 'object_size_changed' : 'content_range_mismatch');
          if (r.ETag !== etag) throw new Fail('object_changed_etag');
          if (r.ContentLength != null && r.ContentLength !== want) throw new Fail('content_length_mismatch');
          let got = 0;
          for await (const c of r.Body) {
            const b = Buffer.isBuffer(c) ? c : Buffer.from(c);
            if (got + b.length > want) throw new Fail('body_exceeds_range');
            got += b.length; hash.update(b); summary.bytes += b.length;
            await writeOut(b);
          }
          if (got !== want) throw new Fail('short_read');
        } finally { try { if (r.Body && r.Body.destroy) r.Body.destroy(); } catch (_) { /* ignore */ } }
      }, Math.min(o.requestTimeoutMs, left()));
      start = end + 1;
    }
    const h2 = await head();
    if (h2.ContentLength !== size || h2.ETag !== etag) throw new Fail('object_changed_during_transfer');
    if (summary.bytes !== size) throw new Fail('byte_count_mismatch');
    const ru = process.resourceUsage();
    Object.assign(summary, { status: 'complete', sha256: hash.digest('hex'), durationMs: Date.now() - t0, maxRssMiB: Math.round(ru.maxRSS / 1024) });
    process.stderr.write(JSON.stringify(summary) + '\n');
    return 0;
  } catch (e) {
    const ru = process.resourceUsage();
    Object.assign(summary, { status: 'failed', reason: errCode(e), durationMs: Date.now() - t0, maxRssMiB: Math.round(ru.maxRSS / 1024),
      note: 'output is INCOMPLETE and must be deleted by name' });
    process.stderr.write(JSON.stringify(summary) + '\n');
    return 3;
  } finally { try { if (s3) s3.destroy(); } catch (_) { /* ignore */ } }
}

module.exports = { parseArgs, canonicalDigest, UsageError };
if (process.env.NEM027_CD2_LIBRARY_MODE !== '1') {
  main(process.argv.slice(2)).then((c) => { process.exitCode = c; }, (e) => { process.stderr.write(JSON.stringify({ status: 'failed', reason: errCode(e) }) + '\n'); process.exitCode = 3; });
}
