'use strict';
/*
 * NEM-027 C/D-5 — whole-object export, revision 4 (PA-CD-27). READ-ONLY. FAIL-CLOSED. NOT APPROVED FOR PRODUCTION.
 * Successor of harness/cd3/export/prod-readonly-object-export.js (revision 3, sha256 4771512c...aa390, unchanged).
 * Revision 4 changes ONLY configuration handling (R-1):
 *   - no fallback credentials or connection defaults: DB_HOST, DB_PORT, DB_USER, DB_PASS, DB_NAME, MINIO_ENDPOINT,
 *     MINIO_PORT, MINIO_ACCESS_KEY, MINIO_SECRET_KEY and MINIO_USE_SSL ('true' | 'false') must all be set explicitly;
 *   - values must be non-empty, without surrounding whitespace or control characters; ports integers 1..65535;
 *   - known default credentials (KNOWN_DEFAULTS) are refused;
 *   - validation runs before the database and S3 client modules are loaded, so no connection can be opened;
 *   - refusals name the missing/invalid VARIABLES only, never their values (exit 2).
 * Everything else (plan/export identity pinning, conditional GETs, deadlines, stall limits, exact size, SHA-256,
 * leak-free output) is unchanged from revision 3.
 *
 * Allowlist: built-in TITLE_ALLOWLIST + explicit --allow <bookId>:<bytes|*> entries whose canonical digest must
 *   equal --allowlist-sha256. '*' (size unknown) is accepted ONLY by --plan (metadata-only preflight, e.g. James).
 * --plan   HEAD only. Requires a non-empty ETag. Prints objectBytes, keyFingerprint, etagFingerprint, lastModified
 *          and planToken = sha256(bookId|objectBytes|keyFingerprint|ETag|lastModified). No body is read.
 * --export requires --expect-bytes == allowlisted exact bytes and --plan-token; HEAD must reproduce the same token
 *          (same object identity, not only the same size), else refused before any GET. Every ranged GET is
 *          conditional (If-Match: <ETag>) and must return 206, exact Content-Range incl. total, Content-Length and
 *          the same ETag. Body chunks must arrive within --idle-ms; stdout must drain within --stdout-stall-ms.
 *          An absolute monotonic deadline (--deadline-ms) bounds the whole run. Final HEAD must reproduce the token.
 * Never prints keys, URLs, credentials or environment values. Exit: 0 ok · 2 refused · 3 failed (output INCOMPLETE).
 */
const crypto = require('crypto');
const BUCKET = 'audio';
const TITLE_ALLOWLIST = [['Ephesians', 'en'], ['Marianela', 'es'], ['James', 'en']];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LIMITS = {
  '--chunk-bytes': ['chunkBytes', 8388608, 1048576, 16777216], '--max-bytes': ['maxBytes', 0, 1, 700000000],
  '--max-requests': ['maxRequests', 0, 2, 2000], '--request-timeout-ms': ['requestTimeoutMs', 30000, 1000, 120000],
  '--connect-timeout-ms': ['connectTimeoutMs', 5000, 500, 30000], '--deadline-ms': ['deadlineMs', 900000, 2000, 3600000],
  '--idle-ms': ['idleMs', 15000, 500, 120000], '--stdout-stall-ms': ['stdoutStallMs', 30000, 500, 300000],
  '--expect-bytes': ['expectBytes', -1, 1, 700000000],
};
class UsageError extends Error {}
class ConfigError extends Error {}
const REQUIRED_ENV = ['DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASS', 'DB_NAME', 'MINIO_ENDPOINT', 'MINIO_PORT', 'MINIO_ACCESS_KEY', 'MINIO_SECRET_KEY', 'MINIO_USE_SSL'];
const KNOWN_DEFAULTS = { MINIO_ACCESS_KEY: ['minioadmin'], MINIO_SECRET_KEY: ['minioadmin', 'changeme'], DB_PASS: ['changeme', 'password', 'postgres', 'noetia'] };

function requireConfig(env) {
  const missing = [], invalid = [];
  for (const k of REQUIRED_ENV) {
    const v = env[k];
    if (typeof v !== 'string' || !v.trim()) { missing.push(k); continue; }
    if (/[\u0000-\u001f\u007f]/.test(v) || v !== v.trim()) invalid.push(k);
  }
  for (const k of ['DB_PORT', 'MINIO_PORT']) {
    if (!missing.includes(k) && !(/^\d{1,5}$/.test(env[k]) && Number(env[k]) >= 1 && Number(env[k]) <= 65535)) invalid.push(k);
  }
  if (!missing.includes('MINIO_USE_SSL') && !['true', 'false'].includes(env.MINIO_USE_SSL)) invalid.push('MINIO_USE_SSL');
  for (const [k, bad] of Object.entries(KNOWN_DEFAULTS)) {
    if (!missing.includes(k) && bad.includes(String(env[k]).trim().toLowerCase())) invalid.push(`${k}(known default)`);
  }
  if (missing.length || invalid.length) {
    const parts = [];
    if (missing.length) parts.push(`missing ${missing.join(',')}`);
    if (invalid.length) parts.push(`invalid ${[...new Set(invalid)].join(',')}`);
    throw new ConfigError(`configuration refused: ${parts.join('; ')}`);
  }
  return {
    db: { host: env.DB_HOST, port: Number(env.DB_PORT), user: env.DB_USER, password: env.DB_PASS, database: env.DB_NAME },
    s3: { endpoint: `${env.MINIO_USE_SSL === 'true' ? 'https' : 'http'}://${env.MINIO_ENDPOINT}:${Number(env.MINIO_PORT)}`, accessKeyId: env.MINIO_ACCESS_KEY, secretAccessKey: env.MINIO_SECRET_KEY },
  };
}
class Fail extends Error { constructor(code) { super(code); this.code = code; } }
const T0 = process.hrtime.bigint();
const elapsedMs = () => Number((process.hrtime.bigint() - T0) / 1000000n);

function canonicalDigest(allow) {
  return crypto.createHash('sha256').update(allow.map((a) => `${a.id}:${a.bytes}`).sort().join('\n')).digest('hex');
}

function parseArgs(argv) {
  const o = { allow: [], mode: null };
  for (const [, [k, d]] of Object.entries(LIMITS)) o[k] = d;
  for (let i = 0; i < argv.length; i++) {
    const f = argv[i], v = argv[i + 1];
    if (f === '--plan' || f === '--export') { if (o.mode) throw new UsageError('one mode only'); o.mode = f.slice(2); continue; }
    if (f === '--book-id') { if (!v || !UUID_RE.test(v)) throw new UsageError('--book-id needs a lowercase UUID'); o.bookId = v; i++; continue; }
    if (f === '--allowlist-sha256') { if (!/^[0-9a-f]{64}$/.test(v || '')) throw new UsageError('--allowlist-sha256 needs 64 hex'); o.digest = v; i++; continue; }
    if (f === '--plan-token') { if (!/^[0-9a-f]{64}$/.test(v || '')) throw new UsageError('--plan-token needs 64 hex'); o.planToken = v; i++; continue; }
    if (f === '--allow') {
      const m = /^([0-9a-f-]{36}):(\d+|\*)$/.exec(v || '');
      if (!m || !UUID_RE.test(m[1])) throw new UsageError('--allow needs <uuid>:<bytes|*>');
      if (o.allow.length >= 3) throw new UsageError('at most 3 --allow entries');
      o.allow.push({ id: m[1], bytes: m[2] === '*' ? '*' : Number(m[2]) }); i++; continue;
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
    if (o.entry.bytes === '*') throw new UsageError('export requires an exact allowlisted size (\'*\' is plan-only)');
    if (!o.planToken) throw new UsageError('--export requires --plan-token from the plan step');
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
const token = (id, bytes, keyFp, etag, lm) => crypto.createHash('sha256').update(`${id}|${bytes}|${keyFp}|${etag}|${lm}`).digest('hex');
function errCode(e) {
  if (e instanceof Fail) return e.code;
  const st = e && e.$metadata && e.$metadata.httpStatusCode;
  const name = (e && typeof e.name === 'string' ? e.name : 'Error').replace(/[^A-Za-z0-9_]/g, '').slice(0, 40);
  if (st === 412 || name === 'PreconditionFailed') return 'precondition_failed_object_changed';
  if (name === 'AbortError' || name === 'TimeoutError') return 'timeout';
  if (st === 404 || name === 'NoSuchKey' || name === 'NotFound') return 'missing_object';
  if (st === 403 || name === 'AccessDenied') return 'access_denied';
  if (e && typeof e.code === 'string' && /^E[A-Z_]{2,30}$/.test(e.code)) return `network_${e.code}`;
  if (e && typeof e.code === 'string' && /^[0-9A-Z]{5}$/.test(e.code)) return `pg_sqlstate_${e.code}`;
  return `error_${name}${st ? `_${st}` : ''}`;
}

async function lookup(pg, cfg, id, remaining) {
  const db = new pg.Client({ host: cfg.db.host, port: cfg.db.port, user: cfg.db.user, password: cfg.db.password, database: cfg.db.database,
    application_name: 'nem027-cd5-object-export',
    connectionTimeoutMillis: Math.min(5000, remaining()), statement_timeout: 10000, query_timeout: 15000, options: '-c default_transaction_read_only=on -c lock_timeout=2000' });
  await db.connect();
  try {
    await db.query('BEGIN TRANSACTION READ ONLY');
    const r = (await db.query('SELECT id, title, language, "audioStreamKey" AS k FROM books WHERE id = $1::uuid', [id])).rows;
    await db.query('ROLLBACK');
    return r[0] || null;
  } finally { await db.end().catch(() => {}); }
}

function bounded(fn, ms, code) {
  const ac = new AbortController();
  let t;
  return Promise.race([fn(ac.signal), new Promise((_, rej) => { t = setTimeout(() => { ac.abort(); rej(new Fail(code)); }, Math.max(1, ms)); })])
    .finally(() => clearTimeout(t));
}

function writeOut(buf, stallMs, remaining) {
  return new Promise((res, rej) => {
    const ok = process.stdout.write(buf, (e) => { if (e) rej(new Fail('stdout_write_failed')); });
    if (ok) return res();
    const t = setTimeout(() => rej(new Fail('stdout_stalled')), Math.max(1, Math.min(stallMs, remaining())));
    process.stdout.once('drain', () => { clearTimeout(t); res(); });
  });
}

async function main(argv) {
  let o;
  try { o = parseArgs(argv); } catch (e) {
    if (e instanceof UsageError) { process.stderr.write(JSON.stringify({ status: 'refused', reason: e.message }) + '\n'); return 2; }
    throw e;
  }
  let cfg;
  try { cfg = requireConfig(process.env); } catch (e) {        // before any client module is loaded: no connection possible
    if (e instanceof ConfigError) { process.stderr.write(JSON.stringify({ status: 'refused', reason: e.message, durationMs: elapsedMs() }) + '\n'); return 2; }
    throw e;
  }
  const remaining = () => o.deadlineMs - elapsedMs();
  const deadlineCheck = () => { if (remaining() <= 0) throw new Fail('deadline'); };
  process.stdout.on('error', () => {});
  const sdk = require('@aws-sdk/client-s3'); const pg = require('pg');
  const S = { tool: 'NEM-027-CD5-object-export-r4', readOnly: true, mode: o.mode, bookId: o.bookId, requests: 0, bytes: 0 };
  let s3;
  try {
    const row = await bounded(() => lookup(pg, cfg, o.bookId, remaining), Math.min(20000, remaining()), 'deadline');
    if (!row) throw new Fail('book_not_found');
    if (!TITLE_ALLOWLIST.some(([t, l]) => t === row.title && l === row.language)) throw new Fail('title_language_not_allowlisted');
    if (!row.k || /^https?:/i.test(row.k)) throw new Fail('no_object_key');
    const keyFp = fp(row.k);
    Object.assign(S, { title: row.title, language: row.language, keyFingerprint: keyFp });
    s3 = new sdk.S3Client({ endpoint: cfg.s3.endpoint, region: 'us-east-1', forcePathStyle: true, maxAttempts: 1,
      credentials: { accessKeyId: cfg.s3.accessKeyId, secretAccessKey: cfg.s3.secretAccessKey },
      requestHandler: { connectionTimeout: o.connectTimeoutMs, requestTimeout: o.requestTimeoutMs },
      requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED', logger: { trace() {}, debug() {}, info() {}, warn() {}, error() {} } });
    const head = async () => {
      deadlineCheck(); S.requests++;
      const h = await bounded((signal) => s3.send(new sdk.HeadObjectCommand({ Bucket: BUCKET, Key: row.k }), { abortSignal: signal }), Math.min(o.requestTimeoutMs, remaining()), remaining() <= o.requestTimeoutMs ? 'deadline' : 'timeout');
      if (typeof h.ETag !== 'string' || !h.ETag.replace(/"/g, '').trim()) throw new Fail('etag_missing');
      if (!Number.isSafeInteger(h.ContentLength) || h.ContentLength <= 0) throw new Fail('bad_content_length');
      const lm = h.LastModified ? new Date(h.LastModified).toISOString() : '';
      return { size: h.ContentLength, etag: h.ETag, lm, tok: token(o.bookId, h.ContentLength, keyFp, h.ETag, lm) };
    };
    const h = await head();
    Object.assign(S, { objectBytes: h.size, etagFingerprint: fp(h.etag), lastModified: h.lm, planToken: h.tok, allowlistedBytes: o.entry.bytes });
    if (o.mode === 'plan') { S.status = 'planned'; S.durationMs = elapsedMs(); process.stderr.write(JSON.stringify(S) + '\n'); return 0; }
    if (h.tok !== o.planToken) throw new Fail('object_differs_from_plan');
    if (h.size !== o.expectBytes) throw new Fail('size_differs_from_expected');
    if (h.size > o.maxBytes) throw new Fail('size_exceeds_max_bytes');
    const hash = crypto.createHash('sha256');
    for (let start = 0; start < h.size;) {
      deadlineCheck();
      if (S.requests >= o.maxRequests) throw new Fail('max_requests');
      const end = Math.min(h.size, start + o.chunkBytes) - 1, want = end - start + 1;
      S.requests++;
      const ac = new AbortController();
      const r = await bounded((signal) => s3.send(new sdk.GetObjectCommand({ Bucket: BUCKET, Key: row.k, Range: `bytes=${start}-${end}`, IfMatch: h.etag }), { abortSignal: signal }),
        Math.min(o.requestTimeoutMs, remaining()), remaining() <= o.requestTimeoutMs ? 'deadline' : 'timeout');
      try {
        if ((r.$metadata && r.$metadata.httpStatusCode) !== 206) throw new Fail(`range_not_honoured_${r.$metadata && r.$metadata.httpStatusCode}`);
        const tot = /\/(\d+)$/.exec(r.ContentRange || '');
        if (r.ContentRange !== `bytes ${start}-${end}/${h.size}`) throw new Fail(tot && Number(tot[1]) !== h.size ? 'object_size_changed' : 'content_range_mismatch');
        if (r.ETag !== h.etag) throw new Fail('object_changed_etag');
        if (r.ContentLength != null && r.ContentLength !== want) throw new Fail('content_length_mismatch');
        const it = r.Body[Symbol.asyncIterator]();
        let got = 0;
        for (;;) {
          deadlineCheck();
          const step = await bounded(() => it.next(), Math.min(o.idleMs, remaining()), remaining() <= o.idleMs ? 'deadline' : 'body_stalled');
          if (step.done) break;
          const b = Buffer.isBuffer(step.value) ? step.value : Buffer.from(step.value);
          if (got + b.length > want) throw new Fail('body_exceeds_range');
          got += b.length; hash.update(b); S.bytes += b.length;
          await writeOut(b, o.stdoutStallMs, remaining);
        }
        if (got !== want) throw new Fail('short_read');
      } finally { try { if (r.Body && r.Body.destroy) r.Body.destroy(); } catch (_) { /* ignore */ } ac.abort(); }
      start = end + 1;
    }
    const h2 = await head();
    if (h2.tok !== h.tok) throw new Fail('object_changed_during_transfer');
    if (S.bytes !== h.size) throw new Fail('byte_count_mismatch');
    const ru = process.resourceUsage();
    Object.assign(S, { status: 'complete', sha256: hash.digest('hex'), durationMs: elapsedMs(), maxRssMiB: Math.round(ru.maxRSS / 1024) });
    process.stderr.write(JSON.stringify(S) + '\n');
    return 0;
  } catch (e) {
    const ru = process.resourceUsage();
    Object.assign(S, { status: 'failed', reason: errCode(e), durationMs: elapsedMs(), maxRssMiB: Math.round(ru.maxRSS / 1024), note: 'output is INCOMPLETE and must be deleted by name' });
    process.stderr.write(JSON.stringify(S) + '\n');
    return 3;
  } finally { try { if (s3) s3.destroy(); } catch (_) { /* ignore */ } }
}

module.exports = { parseArgs, canonicalDigest, token, UsageError, requireConfig, ConfigError, REQUIRED_ENV };
if (process.env.NEM027_CD5_LIBRARY_MODE !== '1') {
  // success: let stdout drain naturally (process.exit could truncate buffered pipe output);
  // failure: output is declared incomplete, so exit immediately (a stalled stdout would otherwise keep the process alive)
  main(process.argv.slice(2)).then((c) => { process.exitCode = c; if (c !== 0) process.exit(c); }, (e) => { process.stderr.write(JSON.stringify({ status: 'failed', reason: errCode(e) }) + '\n'); process.exit(3); });
}
