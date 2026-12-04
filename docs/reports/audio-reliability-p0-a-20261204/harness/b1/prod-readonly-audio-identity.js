'use strict';
/*
 * NEM-027 Checkpoint B.1 — audio identity diagnostic (G0-2 / G0-3). READ-ONLY, BOUNDED.
 * NOT AUTHORIZED FOR PRODUCTION EXECUTION. Runs only under an explicit PO instruction naming
 * the G0 check (b1/09-g0-runbook.md). Self-contained so it can be piped to `node -` like P-1.
 *
 * MODE walk (default)
 *   For 1..6 books named by --book-id, streams the audio object with validated ranged GETs and
 *   walks it frame by frame: ID3v2 tags, ID3v1 TAG blocks, Xing/Info/VBRI frames, MPEG audio
 *   frames, junk. Prints per CHAPTER (a chapter starts at an ID3v2 tag or an Info/Xing frame
 *   that follows audio frames): start byte, audio frames, decoded-duration estimate from frame
 *   count, sha256 (first 16 hex) of the concatenated AUDIO-FRAME bytes (tags and Info frames
 *   excluded), the first frame's main_data_begin (bit reservoir), parameter sets; plus totals.
 *   Two objects with equal payload hashes carry the same audio frames even when tags differ;
 *   unequal full-object hashes do NOT imply different narration (tags can differ).
 *
 * MODE emit (--emit)
 *   For exactly one --book-id, writes raw bytes [--start-byte, --start-byte + --length) to
 *   stdout (cap 524,288 bytes ~ 65 s at 64 kb/s) for off-production listening/decoding. The
 *   JSON summary goes to stderr. Use start bytes printed by a previous walk.
 *
 * NEVER writes to the database or storage, never prints keys, URLs, credentials or env values.
 *
 * OPTIONS (out-of-range values are rejected, not clamped)
 *   --book-id UUID              repeatable, 1..6 (required)
 *   --chunk-bytes N             ranged GET size (default 1048576, 262144..4194304)
 *   --max-bytes-per-object N    walk budget per object (default 52428800, 1048576..734003200)
 *   --max-bytes-total N         walk budget per run (default 134217728, 1048576..1073741824)
 *   --max-chapters N            stop after N complete chapters (default 0 = no limit, 0..2000)
 *   --request-timeout-ms N      per request (default 15000, 1000..60000)
 *   --deadline-ms N             whole run (default 600000, 5000..1800000)
 *   --attempts N                SDK attempts per request (default 2, 1..3)
 *   --emit --start-byte N --length N   emit mode (length 1..524288)
 *
 * EXIT CODES  0 completed · 2 usage error · 3 aborted
 */
const crypto = require('crypto');

const TOOL_REVISION = 'NEM-027-B.1-identity';
const BUCKET = 'audio';
const EMIT_MAX = 524288;

// ── options ─────────────────────────────────────────────────────────────────
const OPTION_SPEC = {
  '--chunk-bytes': ['chunkBytes', 1048576, 262144, 4194304],
  '--max-bytes-per-object': ['maxBytesPerObject', 52428800, 1048576, 734003200],
  '--max-bytes-total': ['maxBytesTotal', 134217728, 1048576, 1073741824],
  '--max-chapters': ['maxChapters', 0, 0, 2000],
  '--request-timeout-ms': ['requestTimeoutMs', 15000, 1000, 60000],
  '--deadline-ms': ['deadlineMs', 600000, 5000, 1800000],
  '--attempts': ['attempts', 2, 1, 3],
  '--start-byte': ['startByte', -1, 0, 1073741824],
  '--length': ['length', 0, 1, EMIT_MAX],
};
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
class UsageError extends Error {}

function parseArgs(argv) {
  const opts = { bookIds: [], emit: false };
  for (const [, [name, def]] of Object.entries(OPTION_SPEC)) opts[name] = def;
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const val = argv[i + 1];
    if (flag === '--emit') { opts.emit = true; continue; }
    if (flag === '--book-id') {
      if (!val || !UUID_RE.test(val)) throw new UsageError('--book-id needs a UUID');
      if (opts.bookIds.length >= 6) throw new UsageError('at most 6 --book-id values');
      opts.bookIds.push(val.toLowerCase());
      i++;
      continue;
    }
    const spec = OPTION_SPEC[flag];
    if (!spec) throw new UsageError(`unknown argument ${JSON.stringify(String(flag).slice(0, 40))}`);
    const [name, , min, max] = spec;
    if (val === undefined || !/^\d+$/.test(val)) throw new UsageError(`${flag} needs an integer`);
    const n = Number(val);
    if (n < min || n > max) throw new UsageError(`${flag} must be between ${min} and ${max}`);
    opts[name] = n;
    i++;
  }
  if (!opts.bookIds.length) throw new UsageError('at least one --book-id is required');
  if (opts.emit) {
    if (opts.bookIds.length !== 1) throw new UsageError('--emit needs exactly one --book-id');
    if (opts.startByte < 0 || opts.length < 1) throw new UsageError('--emit needs --start-byte and --length');
  } else if (opts.startByte >= 0 || opts.length > 0) {
    throw new UsageError('--start-byte/--length are only valid with --emit');
  }
  return opts;
}

// ── MPEG audio structure (same rules as the qualified P-1 parser) ───────────
const SAMPLE_RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
const L3_KBPS = {
  v1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, -1],
  v2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, -1],
};
const MPEG_NAME = { 3: '1', 2: '2', 0: '2.5' };

function readId3(buf, off) {
  if (off + 3 > buf.length) return { status: 'need' };
  if (buf.toString('latin1', off, off + 3) !== 'ID3') return { status: 'absent' };
  if (off + 10 > buf.length) return { status: 'need' };
  const major = buf[off + 3];
  const rev = buf[off + 4];
  const flags = buf[off + 5];
  if (major < 2 || major > 4 || rev === 0xff) return { status: 'malformed' };
  for (let i = 6; i < 10; i++) if (buf[off + i] & 0x80) return { status: 'malformed' };
  const size = (buf[off + 6] << 21) | (buf[off + 7] << 14) | (buf[off + 8] << 7) | buf[off + 9];
  const footer = major === 4 && flags & 0x10 ? 10 : 0;
  return { status: 'present', len: 10 + size + footer };
}

function parseFrameHeader(buf, p) {
  if (p < 0 || p + 4 > buf.length) return null;
  const b1 = buf[p], b2 = buf[p + 1], b3 = buf[p + 2], b4 = buf[p + 3];
  if (b1 !== 0xff || (b2 & 0xe0) !== 0xe0) return null;
  const ver = (b2 >> 3) & 3;
  const layer = (b2 >> 1) & 3;
  if (ver === 1 || layer !== 1) return null;            // Layer III only
  const bri = (b3 >> 4) & 15;
  const sri = (b3 >> 2) & 3;
  if (bri === 0 || bri === 15 || sri === 3) return null; // free-format / bad / reserved
  const sr = SAMPLE_RATES[ver][sri];
  const kbps = (ver === 3 ? L3_KBPS.v1 : L3_KBPS.v2)[bri];
  const spf = ver === 3 ? 1152 : 576;
  const pad = (b3 >> 1) & 1;
  const len = Math.floor(((spf / 8) * kbps * 1000) / sr) + pad;
  const mono = ((b4 >> 6) & 3) === 3;
  return { p, ver, sr, kbps, spf, len, mono, crc: (b2 & 1) === 0, mpeg: MPEG_NAME[ver] };
}

/** Xing/Info/VBRI inside frame f (bounded by the frame end, PA-A1-02). */
function vbrTag(buf, f) {
  const frameEnd = f.p + f.len;
  const side = f.ver === 3 ? (f.mono ? 17 : 32) : f.mono ? 9 : 17;
  const cands = [f.p + 4 + side];
  if (f.crc) cands.unshift(f.p + 6 + side);
  for (const off of cands) {
    if (off + 8 > frameEnd) continue;
    const tag = buf.toString('latin1', off, off + 4);
    if (tag !== 'Xing' && tag !== 'Info') continue;
    const flags = buf.readUInt32BE(off + 4);
    let q = off + 8;
    let frames = null;
    let bytes = null;
    if (flags & 1) { if (q + 4 > frameEnd) return { type: tag, malformed: true }; frames = buf.readUInt32BE(q); q += 4; }
    if (flags & 2) { if (q + 4 > frameEnd) return { type: tag, malformed: true }; bytes = buf.readUInt32BE(q); }
    return { type: tag, frames, bytes };
  }
  const v = f.p + 4 + 32;
  if (v + 18 <= frameEnd && buf.toString('latin1', v, v + 4) === 'VBRI') {
    return { type: 'VBRI', bytes: buf.readUInt32BE(v + 10), frames: buf.readUInt32BE(v + 14) };
  }
  return null;
}

/** main_data_begin of a Layer III frame (bit reservoir back-pointer, bytes). */
function mainDataBegin(buf, f) {
  const o = f.p + 4 + (f.crc ? 2 : 0);
  if (f.ver === 3) return (buf[o] << 1) | (buf[o + 1] >> 7);
  return buf[o];
}

const fingerprint = (key) => crypto.createHash('sha256').update(String(key)).digest('hex').slice(0, 12);
const round3 = (x) => Math.round(x * 1000) / 1000;

/**
 * Streaming walker. feed() receives contiguous object bytes; nextOffset tells the caller where
 * the next ranged GET must start (it can jump over large ID3v2 tags without reading them).
 */
class Walker {
  constructor(objectBytes, maxChapters) {
    this.size = objectBytes;
    this.maxChapters = maxChapters;
    this.buf = Buffer.alloc(0);
    this.base = 0;          // object offset of buf[0]
    this.nextOffset = 0;    // next byte the caller must fetch
    this.chapters = [];
    this.total = crypto.createHash('sha256');
    this.totals = { audioFrames: 0, audioBytes: 0, samples: 0, id3v2Bytes: 0, id3v2Skipped: 0, id3v1Bytes: 0,
                    infoFrames: 0, junkBytes: 0, junkRuns: 0, truncatedTailBytes: 0 };
    this.paramSets = new Set();
    this.bitrates = new Set();
    this.stop = null;
    this.inJunk = false;
    this.prev = null;
    this.open(0);
  }

  open(startByte) {
    if (this.maxChapters && this.chapters.length >= this.maxChapters) { this.stop = 'max_chapters'; return false; }
    const c = { index: this.chapters.length, startByte, id3v2Bytes: 0, info: null, audioFrames: 0, audioBytes: 0,
                samples: 0, sr: null, firstMainDataBegin: null, params: new Set(), hash: crypto.createHash('sha256') };
    this.chapters.push(c);
    this.cur = c;
    return true;
  }

  boundary(at) {
    if (this.cur.audioFrames > 0) return this.open(at);
    return true;
  }

  feed(chunk, chunkStart, eof) {
    if (chunkStart !== this.base + this.buf.length) { this.buf = chunk; this.base = chunkStart; }
    else this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    let p = 0;
    const b = this.buf;
    const end = b.length;
    while (!this.stop) {
      const abs = this.base + p;
      if (abs >= this.size) break;
      const left = end - p;
      if (left < 10 && !eof) break;
      if (b[p] === 0x49 /* I */) {
        const t = readId3(b, p);
        if (t.status === 'need' && !eof) break;
        if (t.status === 'present') {
          this.endJunk();
          if (!this.boundary(abs)) break;
          this.cur.id3v2Bytes += t.len;
          this.totals.id3v2Bytes += t.len;
          if (p + t.len > end) {                      // skip the rest without reading it
            this.totals.id3v2Skipped += p + t.len - end;
            this.buf = Buffer.alloc(0);
            this.base = abs + t.len;
            this.nextOffset = this.base;
            return;
          }
          p += t.len;
          continue;
        }
      }
      if (b[p] === 0x54 /* T */ && left >= 3 && b.toString('latin1', p, p + 3) === 'TAG') {
        if (left < 128 && !eof) break;
        if (left >= 128) { this.endJunk(); this.totals.id3v1Bytes += 128; p += 128; continue; }
      }
      const f = b[p] === 0xff ? parseFrameHeader(b, p) : null;
      if (f) {
        if (f.len > left) {
          if (!eof) break;
          this.endJunk();
          this.totals.truncatedTailBytes += left;
          p = end;
          break;
        }
        const nextP = p + f.len;
        if (nextP + 4 > end && !eof && this.base + nextP < this.size) break;
        const atEnd = this.base + nextP >= this.size;
        const succ = atEnd || nextP + 3 > end ? true
          : !!parseFrameHeader(b, nextP) || b.toString('latin1', nextP, nextP + 3) === 'ID3'
            || b.toString('latin1', nextP, nextP + 3) === 'TAG';
        // A frame that directly continues a confirmed frame with the same version and sample
        // rate is accepted even when junk follows it (last frame of a chapter before garbage).
        const chained = this.prev && this.prev.end === abs && this.prev.ver === f.ver && this.prev.sr === f.sr;
        if (succ || chained) {
          this.prev = { end: abs + f.len, ver: f.ver, sr: f.sr };
          this.endJunk();
          const tag = vbrTag(b, f);
          if (tag) {
            if (!this.boundary(abs)) break;
            this.totals.infoFrames++;
            if (!this.cur.info) this.cur.info = { type: tag.type, frames: tag.frames, bytes: tag.bytes };
          } else {
            const c = this.cur;
            const frame = b.subarray(p, nextP);
            if (c.audioFrames === 0) c.firstMainDataBegin = mainDataBegin(b, f);
            c.hash.update(frame);
            this.total.update(frame);
            c.audioFrames++;
            c.audioBytes += f.len;
            c.samples += f.spf;
            c.sr = c.sr || f.sr;
            const ps = `MPEG-${f.mpeg}/${f.sr}/${f.mono ? 'mono' : 'stereo'}`;
            c.params.add(ps);
            this.paramSets.add(ps);
            this.bitrates.add(f.kbps);
            this.totals.audioFrames++;
            this.totals.audioBytes += f.len;
            this.totals.samples += f.spf / f.sr;   // seconds
          }
          p = nextP;
          continue;
        }
      }
      if (!this.inJunk) { this.inJunk = true; this.totals.junkRuns++; }
      this.totals.junkBytes++;
      p++;
    }
    this.buf = b.subarray(p);
    this.base += p;
    this.nextOffset = this.base + this.buf.length;
  }

  endJunk() { this.inJunk = false; }

  result() {
    return {
      chapters: this.chapters.map((c) => ({
        index: c.index, startByte: c.startByte, id3v2Bytes: c.id3v2Bytes, info: c.info,
        audioFrames: c.audioFrames, audioBytes: c.audioBytes,
        durationSeconds: c.sr ? round3(c.samples / c.sr) : 0,
        payloadSha256_16: c.hash.digest('hex').slice(0, 16),
        firstMainDataBegin: c.firstMainDataBegin, params: [...c.params],
      })),
      totals: { ...this.totals, durationSeconds: round3(this.totals.samples), samples: undefined,
                payloadSha256_16: this.total.digest('hex').slice(0, 16) },
      paramSets: [...this.paramSets], bitratesKbps: [...this.bitrates].sort((a, b) => a - b),
    };
  }
}

// ── storage access (bounded; same validation as P-1) ────────────────────────
class ProbeError extends Error {
  constructor(code) { super(code); this.code = code; }
}
function errorCode(e) {
  if (e instanceof ProbeError) return e;
  const status = e && e.$metadata && e.$metadata.httpStatusCode;
  const name = (e && typeof e.name === 'string' ? e.name : 'Error').replace(/[^A-Za-z0-9_]/g, '').slice(0, 40);
  if (name === 'AbortError' || name === 'TimeoutError') return new ProbeError('timeout');
  if (name === 'NotFound' || name === 'NoSuchKey' || status === 404) return new ProbeError('missing_object');
  if (status === 403 || name === 'AccessDenied' || name === 'Forbidden') return new ProbeError('access_denied');
  if (e && typeof e.code === 'string' && /^E[A-Z_]{2,30}$/.test(e.code)) return new ProbeError(`network_${e.code}`);
  if (e && typeof e.code === 'string' && /^[0-9A-Z]{5}$/.test(e.code)) return new ProbeError(`pg_sqlstate_${e.code}`);
  return new ProbeError(`error_${name}${status ? `_${status}` : ''}`);
}
async function sendWithTimeout(s3, command, ms) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try { return await s3.send(command, { abortSignal: ac.signal }); } finally { clearTimeout(t); }
}
async function rangedGet(s3, GetObjectCommand, key, start, end, objectBytes, ctx, ms) {
  ctx.requests++;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), ms);
  let res;
  try {
    res = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key, Range: `bytes=${start}-${end}` }),
      { abortSignal: ac.signal });
    const status = res.$metadata && res.$metadata.httpStatusCode;
    if (status !== 206) throw new ProbeError(`range_not_honoured_status_${status}`);
    const m = /^bytes (\d+)-(\d+)\/(\d+|\*)$/.exec(res.ContentRange || '');
    if (!m) throw new ProbeError('range_missing_or_invalid_content_range');
    const [rs, re, total] = [Number(m[1]), Number(m[2]), m[3]];
    if (rs !== start || re !== end || (total !== '*' && Number(total) !== objectBytes)) {
      throw new ProbeError('range_content_range_mismatch');
    }
    const expected = re - rs + 1;
    const chunks = [];
    let got = 0;
    for await (const c of res.Body) {
      const chunk = Buffer.isBuffer(c) ? c : Buffer.from(c);
      if (got + chunk.length > expected) { ctx.bytesRead += expected - got; throw new ProbeError('range_body_exceeds_content_range'); }
      chunks.push(chunk);
      got += chunk.length;
    }
    ctx.bytesRead += got;
    if (got !== expected) throw new ProbeError('range_body_short');
    return Buffer.concat(chunks, got);
  } catch (e) {
    throw errorCode(e);
  } finally {
    clearTimeout(timer);
    try { if (res && res.Body && typeof res.Body.destroy === 'function') res.Body.destroy(); } catch (_) { /* ignore */ }
  }
}

// ── database (read-only, bounded) ───────────────────────────────────────────
async function selectBooks(pg, ids) {
  const db = new pg.Client({
    host: process.env.DB_HOST || 'db',
    port: parseInt(process.env.DB_PORT || '5432', 10),
    user: process.env.DB_USER || 'noetia',
    password: process.env.DB_PASS,
    database: process.env.DB_NAME || 'noetia',
    application_name: 'nem027-b1-audio-identity',
    connectionTimeoutMillis: 5000,
    statement_timeout: 15000,
    query_timeout: 20000,
    options: '-c default_transaction_read_only=on -c lock_timeout=2000',
  });
  await db.connect();
  try {
    await db.query('BEGIN TRANSACTION READ ONLY');
    const rows = (await db.query(`SELECT b.id, b.title, b.language, b."audioStreamKey" AS k
        FROM books b WHERE b.id = ANY($1::uuid[]) AND b."audioStreamKey" IS NOT NULL
         AND b."audioStreamKey" NOT LIKE 'http%' ORDER BY b.title, b.id LIMIT 6`, [ids])).rows;
    await db.query('ROLLBACK');
    return rows;
  } finally {
    await db.end().catch(() => {});
  }
}

function makeS3(sdk, opts) {
  const useSsl = process.env.MINIO_USE_SSL === 'true';
  return new sdk.S3Client({
    endpoint: `${useSsl ? 'https' : 'http'}://${process.env.MINIO_ENDPOINT || 'storage'}:${parseInt(process.env.MINIO_PORT || '9000', 10)}`,
    region: 'us-east-1',
    forcePathStyle: true,
    credentials: { accessKeyId: process.env.MINIO_ACCESS_KEY || 'minioadmin', secretAccessKey: process.env.MINIO_SECRET_KEY || 'minioadmin' },
    maxAttempts: opts.attempts,
    requestHandler: { connectionTimeout: 5000, requestTimeout: opts.requestTimeoutMs },
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    logger: { trace() {}, debug() {}, info() {}, warn() {}, error() {} },
  });
}

async function walkObject(sdk, s3, row, opts, budget, remainingMs) {
  const ctx = { requests: 0, bytesRead: 0 };
  const ms = () => Math.max(1, Math.min(opts.requestTimeoutMs, remainingMs()));
  const base = { title: row.title, bookId: row.id, language: row.language, keyFingerprint: fingerprint(row.k) };
  try {
    ctx.requests++;
    const head = await sendWithTimeout(s3, new sdk.HeadObjectCommand({ Bucket: BUCKET, Key: row.k }), ms());
    const size = head.ContentLength;
    if (!Number.isSafeInteger(size) || size <= 0) return { ...base, ...ctx, status: 'failed', reason: 'bad_content_length' };
    const w = new Walker(size, opts.maxChapters);
    let stopped = null;
    while (w.nextOffset < size && !w.stop) {
      if (remainingMs() <= 0) { stopped = 'deadline'; break; }
      const objLeft = opts.maxBytesPerObject - ctx.bytesRead;
      const runLeft = budget.left();
      if (objLeft <= 0) { stopped = 'max_bytes_per_object'; break; }
      if (runLeft <= 0) { stopped = 'max_bytes_total'; break; }
      const start = w.nextOffset;
      const len = Math.min(opts.chunkBytes, size - start, objLeft, runLeft);
      const before = ctx.bytesRead;
      const chunk = await rangedGet(s3, sdk.GetObjectCommand, row.k, start, start + len - 1, size, ctx, ms());
      budget.used += ctx.bytesRead - before;
      w.feed(chunk, start, start + len >= size);
    }
    const r = w.result();
    return { ...base, ...ctx, status: 'walked', objectBytes: size,
             complete: !stopped && !w.stop && w.nextOffset >= size, stoppedBy: stopped || w.stop || null, ...r };
  } catch (e) {
    return { ...base, ...ctx, status: 'failed', reason: errorCode(e).code };
  }
}

// ── main ────────────────────────────────────────────────────────────────────
async function main(argv) {
  const started = Date.now();
  let opts;
  try { opts = parseArgs(argv); } catch (e) {
    if (e instanceof UsageError) { process.stderr.write(`usage error: ${e.message}\n`); return 2; }
    throw e;
  }
  const remainingMs = () => opts.deadlineMs - (Date.now() - started);
  const sdk = require('@aws-sdk/client-s3');
  const pg = require('pg');
  let rows;
  try { rows = await selectBooks(pg, opts.bookIds); } catch (e) {
    process.stderr.write(`aborted: database step failed (${errorCode(e).code})\n`);
    return 3;
  }
  const s3 = makeS3(sdk, opts);
  try {
    if (opts.emit) {
      const ctx = { requests: 0, bytesRead: 0 };
      if (rows.length !== 1) { process.stderr.write(`${JSON.stringify({ tool: TOOL_REVISION, status: 'failed', reason: 'book_not_eligible' })}\n`); return 3; }
      const row = rows[0];
      ctx.requests++;
      const head = await sendWithTimeout(s3, new sdk.HeadObjectCommand({ Bucket: BUCKET, Key: row.k }), opts.requestTimeoutMs);
      const size = head.ContentLength;
      if (opts.startByte >= size) { process.stderr.write(`${JSON.stringify({ tool: TOOL_REVISION, status: 'failed', reason: 'start_beyond_object' })}\n`); return 3; }
      const end = Math.min(size, opts.startByte + opts.length) - 1;
      const bytes = await rangedGet(s3, sdk.GetObjectCommand, row.k, opts.startByte, end, size, ctx, opts.requestTimeoutMs);
      process.stdout.write(bytes);
      const ru = process.resourceUsage();
      process.stderr.write(`${JSON.stringify({ tool: TOOL_REVISION, readOnly: true, mode: 'emit', title: row.title, bookId: row.id,
        keyFingerprint: fingerprint(row.k), objectBytes: size, startByte: opts.startByte, bytesEmitted: bytes.length,
        sha256_16: crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 16), ...ctx,
        durationMs: Date.now() - started, resource: { maxRssMiB: Math.round(ru.maxRSS / 1024) } })}\n`);
      return 0;
    }
    const budget = { used: 0, left() { return opts.maxBytesTotal - this.used; } };
    const results = [];
    for (const row of rows) {
      results.push(await walkObject(sdk, s3, row, opts, budget, remainingMs));
      process.stderr.write(`progress ${results.length}/${rows.length}\n`);
    }
    const fp = {};
    for (const r of results) (fp[r.keyFingerprint] = fp[r.keyFingerprint] || []).push(r.bookId);
    const pay = {};
    for (const r of results) if (r.totals) (pay[r.totals.payloadSha256_16] = pay[r.totals.payloadSha256_16] || []).push(r.bookId);
    const ru = process.resourceUsage();
    const summary = {
      tool: TOOL_REVISION, readOnly: true, mode: 'walk',
      options: { ...opts, bookIds: opts.bookIds.length },
      requested: opts.bookIds.length, eligible: rows.length,
      sharedKeyGroups: Object.values(fp).filter((g) => g.length > 1),
      equalPayloadGroups: Object.values(pay).filter((g) => g.length > 1),
      requestsTotal: results.reduce((s, r) => s + (r.requests || 0), 0),
      bytesReadTotal: results.reduce((s, r) => s + (r.bytesRead || 0), 0),
      durationMs: Date.now() - started,
      resource: { maxRssMiB: Math.round(ru.maxRSS / 1024), userCpuMs: Math.round(ru.userCPUTime / 1000) },
    };
    process.stdout.write(`${JSON.stringify({ summary, rows: results }, null, 1)}\n`);
    return 0;
  } finally {
    try { s3.destroy(); } catch (_) { /* ignore */ }
  }
}

module.exports = { parseArgs, Walker, readId3, parseFrameHeader, vbrTag, mainDataBegin, UsageError };

if (process.env.NEM027_B1_LIBRARY_MODE !== '1') {
  main(process.argv.slice(2)).then(
    (code) => { process.exitCode = code; },
    (e) => { process.stderr.write(`aborted: ${errorCode(e).code}\n`); process.exitCode = 3; },
  );
}
