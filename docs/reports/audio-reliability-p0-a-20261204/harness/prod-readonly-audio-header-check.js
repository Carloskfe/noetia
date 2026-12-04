'use strict';
/*
 * NEM-027 Checkpoint A.1 — audio packaging diagnostic (P-1). READ-ONLY, BOUNDED.
 * Revision A.1. Supersedes the Checkpoint A version, which is preserved verbatim at
 * harness/checkpoint-a-original/prod-readonly-audio-header-check.js.
 *
 * WHAT IT DOES
 *   For a bounded, deterministic selection of books whose books."audioStreamKey" is a
 *   storage object key (not an http URL), it issues one HEAD and at most two ranged GETs
 *   per object against the internal MinIO endpoint, reads at most --max-bytes bytes per
 *   object, and parses the leading MPEG audio structure:
 *     ID3v2 tag(s) -> first valid MPEG audio frame -> Xing/Info (or VBRI) header at its
 *     structural position inside that frame.
 *   It compares the header's declared byte count / duration with the real object size and
 *   with the book's maximum valid sync-map timestamp.
 *
 * WHAT IT DOES NOT DO
 *   It never writes to the database or to storage, never downloads whole objects, never
 *   prints storage keys, URLs, credentials or environment values, and never tests runtime
 *   playback. Its result is a SUSPECTED PACKAGING ANOMALY, not a confirmed runtime
 *   seekability defect: every row carries runtimeSeekability: "NOT_TESTED".
 *
 * HOW TO RUN (see docs/reports/audio-reliability-p0-a-20261204/a1/production-runbook.md)
 *   docker compose --env-file .env.production -f docker-compose.server.yml exec -T api \
 *     node --max-old-space-size=96 - --max-objects 3 < /root/nem027-a1/prod-readonly-audio-header-check.js
 *
 * OPTIONS (all bounded; out-of-range values are rejected, not clamped)
 *   --max-objects N        objects to inspect (default 5, 1..500)
 *   --offset N             skip the first N eligible books in (title, id) order (default 0)
 *   --book-id UUID         inspect only these books (repeatable, max 20; overrides offset)
 *   --concurrency N        parallel objects (default 1, 1..4)
 *   --max-bytes N          byte budget per object (default 131072, 8192..1048576)
 *   --request-timeout-ms N per HTTP request (default 10000, 1000..60000)
 *   --deadline-ms N        whole run (default 180000, 5000..1800000)
 *   --attempts N           SDK attempts per request incl. the first (default 2, 1..3)
 *
 * ENVIRONMENT (the api container already has these; nothing is printed)
 *   MINIO_ENDPOINT, MINIO_PORT, MINIO_USE_SSL, MINIO_ACCESS_KEY, MINIO_SECRET_KEY
 *   DB_HOST, DB_PORT, DB_USER, DB_PASS, DB_NAME
 *   Defaults mirror services/api/src/storage/storage.service.ts and data-source.ts.
 *
 * EXIT CODES  0 completed (whatever the classifications) · 2 usage error · 3 aborted
 */
const crypto = require('crypto');

const TOOL_REVISION = 'NEM-027-A.1';
const BUCKET = 'audio';

// ── options ─────────────────────────────────────────────────────────────────
const OPTION_SPEC = {
  '--max-objects': ['maxObjects', 5, 1, 500],
  '--offset': ['offset', 0, 0, 100000],
  '--concurrency': ['concurrency', 1, 1, 4],
  '--max-bytes': ['maxBytes', 131072, 8192, 1048576],
  '--request-timeout-ms': ['requestTimeoutMs', 10000, 1000, 60000],
  '--deadline-ms': ['deadlineMs', 180000, 5000, 1800000],
  '--attempts': ['attempts', 2, 1, 3],
};
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseArgs(argv) {
  const opts = { bookIds: [] };
  for (const [, [name, def]] of Object.entries(OPTION_SPEC)) opts[name] = def;
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const val = argv[i + 1];
    if (flag === '--book-id') {
      if (!val || !UUID_RE.test(val)) throw new UsageError('--book-id needs a UUID');
      if (opts.bookIds.length >= 20) throw new UsageError('at most 20 --book-id values');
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
  return opts;
}
class UsageError extends Error {}

// ── MPEG audio structure ────────────────────────────────────────────────────
// version bits: 3 = MPEG-1, 2 = MPEG-2, 0 = MPEG-2.5, 1 = reserved
const SAMPLE_RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
const L3_KBPS = {
  v1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, -1],
  v2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, -1],
};
const MPEG_NAME = { 3: '1', 2: '2', 0: '2.5' };
const LAYER_NAME = { 1: 'III', 2: 'II', 3: 'I' };
const FRAME_SCAN_LIMIT = 4096; // bytes after the tags searched for the first frame

/** ID3v2 tag at `off`. Validates magic, version and synchsafe size before trusting it. */
function readId3(buf, off) {
  if (off + 3 > buf.length) return { status: 'absent' };
  if (buf.toString('latin1', off, off + 3) !== 'ID3') return { status: 'absent' };
  if (off + 10 > buf.length) return { status: 'truncated' };
  const major = buf[off + 3];
  const rev = buf[off + 4];
  const flags = buf[off + 5];
  if (major < 2 || major > 4 || rev === 0xff) return { status: 'malformed', reason: 'id3_bad_version' };
  for (let i = 6; i < 10; i++) {
    if (buf[off + i] & 0x80) return { status: 'malformed', reason: 'id3_size_not_synchsafe' };
  }
  const size = (buf[off + 6] << 21) | (buf[off + 7] << 14) | (buf[off + 8] << 7) | buf[off + 9];
  const footer = major === 4 && flags & 0x10 ? 10 : 0;
  return { status: 'present', major, end: off + 10 + size + footer };
}

/** Parses a 4-byte MPEG audio frame header at p; null when it is not a valid header. */
function parseFrameHeader(buf, p) {
  if (p < 0 || p + 4 > buf.length) return null;
  const b1 = buf[p], b2 = buf[p + 1], b3 = buf[p + 2], b4 = buf[p + 3];
  if (b1 !== 0xff || (b2 & 0xe0) !== 0xe0) return null;
  const ver = (b2 >> 3) & 3;
  const layer = (b2 >> 1) & 3;
  if (ver === 1 || layer === 0) return null;
  const bri = (b3 >> 4) & 15;
  const sri = (b3 >> 2) & 3;
  if (bri === 0 || bri === 15 || sri === 3) return null; // free-format / bad / reserved
  const sr = SAMPLE_RATES[ver][sri];
  const base = { p, ver, layer, sr, mpeg: MPEG_NAME[ver], layerName: LAYER_NAME[layer] };
  if (layer !== 1) return { ...base, unsupportedLayer: true };
  const kbps = (ver === 3 ? L3_KBPS.v1 : L3_KBPS.v2)[bri];
  const spf = ver === 3 ? 1152 : 576;
  const pad = (b3 >> 1) & 1;
  const len = Math.floor(((spf / 8) * kbps * 1000) / sr) + pad;
  const mono = ((b4 >> 6) & 3) === 3;
  return { ...base, crc: (b2 & 1) === 0, kbps, spf, len, mono };
}

/** First MPEG frame at or after `start` whose successor (if inside buf) is consistent. */
function findFirstFrame(buf, start) {
  const limit = Math.min(buf.length - 4, start + FRAME_SCAN_LIMIT);
  for (let p = start; p <= limit; p++) {
    if (buf[p] !== 0xff) continue;
    const f = parseFrameHeader(buf, p);
    if (!f) continue;
    if (f.unsupportedLayer) return { frame: f, confirmed: false };
    const nextP = p + f.len;
    if (nextP + 4 > buf.length) return { frame: f, confirmed: false };
    const n = parseFrameHeader(buf, nextP);
    if (n && !n.unsupportedLayer && n.ver === f.ver && n.layer === f.layer && n.sr === f.sr) {
      return { frame: f, confirmed: true };
    }
  }
  return null;
}

/** Xing/Info at its structural offset inside frame f, else VBRI at +32; bounds-checked. */
function readVbrHeader(buf, f) {
  // PA-A1-02 (Checkpoint B): a Xing/Info/VBRI header lives INSIDE the first audio frame.
  // Every read is bounded by the frame end (f.p + f.len), not only by the buffer, so bytes
  // of the following frame can never be interpreted as header fields. Buffer shortfall
  // inside the frame is 'truncated'; a header whose fields would cross the frame end is
  // 'malformed' (vbr_fields_exceed_frame); a tag position outside the frame is not a tag.
  const frameEnd = f.p + f.len;
  const need = (end, tag) => {
    if (end > frameEnd) return { status: 'malformed', type: tag, reason: 'vbr_fields_exceed_frame' };
    if (end > buf.length) return { status: 'truncated', type: tag };
    return null;
  };
  const side = f.ver === 3 ? (f.mono ? 17 : 32) : f.mono ? 9 : 17;
  const candidates = [f.p + 4 + side];
  if (f.crc) candidates.unshift(f.p + 6 + side);
  for (const off of candidates) {
    if (off + 4 > frameEnd) continue; // cannot hold a tag inside this frame
    if (off + 4 > buf.length) return { status: 'truncated' };
    const tag = buf.toString('latin1', off, off + 4);
    if (tag !== 'Xing' && tag !== 'Info') continue;
    let bad = need(off + 8, tag);
    if (bad) return bad;
    const flags = buf.readUInt32BE(off + 4);
    let q = off + 8;
    let frames = null;
    let bytes = null;
    if (flags & 1) {
      bad = need(q + 4, tag);
      if (bad) return bad;
      frames = buf.readUInt32BE(q);
      q += 4;
    }
    if (flags & 2) {
      bad = need(q + 4, tag);
      if (bad) return bad;
      bytes = buf.readUInt32BE(q);
    }
    if ((flags & 1 && frames === 0) || (flags & 2 && bytes === 0)) {
      return { status: 'malformed', type: tag, reason: 'zero_frame_or_byte_count' };
    }
    return { status: 'present', type: tag, location: 'xing_offset', frames, bytes };
  }
  const v = f.p + 4 + 32;
  if (v + 4 <= frameEnd && v + 4 <= buf.length && buf.toString('latin1', v, v + 4) === 'VBRI') {
    const bad = need(v + 18, 'VBRI');
    if (bad) return bad;
    const bytes = buf.readUInt32BE(v + 10);
    const frames = buf.readUInt32BE(v + 14);
    if (!frames || !bytes) return { status: 'malformed', type: 'VBRI', reason: 'zero_frame_or_byte_count' };
    return { status: 'present', type: 'VBRI', location: 'vbri_offset', frames, bytes };
  }
  return { status: 'absent' };
}

/** Container/codec sniffing for formats this tool does not analyse. */
function sniffOtherFormat(buf, off) {
  const s = (a, b) => (off + b <= buf.length ? buf.toString('latin1', off + a, off + b) : '');
  if (s(4, 8) === 'ftyp') return 'mp4_family';
  if (s(0, 4) === 'OggS') return 'ogg';
  if (s(0, 4) === 'fLaC') return 'flac';
  if (s(0, 4) === 'RIFF' && s(8, 12) === 'WAVE') return 'wav';
  if (off + 2 <= buf.length && buf[off] === 0xff && (buf[off + 1] & 0xf6) === 0xf0) return 'aac_adts';
  return null;
}

/**
 * Pure analysis of the leading bytes. `buf` holds object bytes starting at `base`.
 * Returns the structural facts; classification is separate (classify()).
 */
function analyzeLeadingBytes(buf, base, objectBytes) {
  const out = { audioStart: null, id3: [], format: null, frame: null, vbr: null, reasons: [] };
  let off = 0;
  if (base === 0) {
    for (let i = 0; i < 3; i++) { // stacked tags are rare; bounded to 3
      const t = readId3(buf, off);
      if (t.status === 'absent') break;
      out.id3.push(t.status === 'present' ? { major: t.major, end: t.end } : { status: t.status });
      if (t.status !== 'present') { out.reasons.push(t.reason || 'id3_truncated'); return out; }
      if (t.end >= objectBytes) { out.reasons.push('id3_size_exceeds_object'); return out; }
      off = t.end;
      if (off >= buf.length) { out.audioStart = off; out.reasons.push('needs_window_at_audio_start'); return out; }
    }
  } else {
    off = 0; // caller positioned the window at audioStart
  }
  out.audioStart = base + off;
  const other = sniffOtherFormat(buf, off);
  if (other) { out.format = other; return out; }
  const found = findFirstFrame(buf, off);
  if (!found) { out.format = 'unrecognized'; out.reasons.push('no_mpeg_frame_in_scan_window'); return out; }
  const f = found.frame;
  out.frame = { offset: base + f.p, mpeg: f.mpeg, layer: f.layerName, sampleRate: f.sr, kbps: f.kbps ?? null,
                channelMode: f.mono === undefined ? null : f.mono ? 'mono' : 'multi', confirmedBySuccessor: found.confirmed };
  if (f.unsupportedLayer) { out.format = `mpeg_layer_${f.layerName}`; return out; }
  out.format = 'mp3';
  if (base + f.p > out.audioStart) out.reasons.push(`skipped_${base + f.p - out.audioStart}_bytes_before_first_frame`);
  const v = readVbrHeader(buf, f);
  out.vbr = { status: v.status, type: v.type || null, frames: v.frames ?? null, bytes: v.bytes ?? null };
  if (v.status === 'truncated') out.reasons.push('vbr_header_truncated');
  if (v.status === 'malformed') out.reasons.push(v.reason);
  if (v.status === 'present' && v.frames) out.vbr.declaredSeconds = round1((v.frames * f.spf) / f.sr);
  if (v.status === 'present' && !v.bytes && v.type === 'Info' && v.frames && f.kbps) {
    out.vbr.estimatedBytesCbr = Math.round((v.frames * f.spf * f.kbps * 1000) / 8 / f.sr);
  }
  return out;
}

const SHARE_LOW = 0.95;
const SHARE_HIGH = 1.02;
/**
 * suspect_packaging_anomaly | consistent | indeterminate | unsupported_format
 * Missing headers alone never make an object suspect.
 */
function classify(a, objectBytes, mapMaxEnd) {
  const signals = [];
  const reasons = [...a.reasons];
  if (a.format && a.format !== 'mp3' && a.format !== 'unrecognized') {
    return { classification: 'unsupported_format', signals, reasons: [...reasons, `format_${a.format}`] };
  }
  if (a.format !== 'mp3') return { classification: 'indeterminate', signals, reasons };
  const v = a.vbr;
  if (!v || v.status !== 'present') {
    if (v && v.status === 'absent') reasons.push('no_xing_info_vbri_header');
    return { classification: 'indeterminate', signals, reasons };
  }
  const payload = objectBytes - a.audioStart;
  let share = null;
  if (v.bytes) {
    share = v.bytes / payload;
    if (share < SHARE_LOW) signals.push('declared_bytes_below_95pct_of_audio_payload');
    if (share > SHARE_HIGH) signals.push('declared_bytes_exceed_audio_payload');
  } else if (v.estimatedBytesCbr) {
    share = v.estimatedBytesCbr / payload;
    if (share < SHARE_LOW) signals.push('estimated_cbr_bytes_below_95pct_of_audio_payload');
    if (share > SHARE_HIGH) signals.push('estimated_cbr_bytes_exceed_audio_payload');
  } else {
    reasons.push('header_without_byte_count');
  }
  if (v.declaredSeconds != null && mapMaxEnd != null && mapMaxEnd > v.declaredSeconds * 1.05 + 5) {
    signals.push('declared_duration_shorter_than_max_sync_timestamp');
  }
  if (mapMaxEnd == null) reasons.push('no_valid_sync_timestamps_for_duration_check');
  const r = { signals, reasons, declaredShareOfAudioPayload: share == null ? null : round3(share) };
  if (signals.length) return { classification: 'suspect_packaging_anomaly', ...r };
  if (share == null) return { classification: 'indeterminate', ...r };
  return { classification: 'consistent', ...r };
}

const round1 = (x) => Math.round(x * 10) / 10;
const round3 = (x) => Math.round(x * 1000) / 1000;
const fingerprint = (key) => crypto.createHash('sha256').update(String(key)).digest('hex').slice(0, 12);

// ── storage access (bounded) ────────────────────────────────────────────────
class ProbeError extends Error {
  constructor(code, category) { super(code); this.code = code; this.category = category; }
}

function errorCode(e) {
  if (e instanceof ProbeError) return e;
  const status = e && e.$metadata && e.$metadata.httpStatusCode;
  const name = (e && typeof e.name === 'string' ? e.name : 'Error').replace(/[^A-Za-z0-9_]/g, '').slice(0, 40);
  if (name === 'AbortError' || name === 'TimeoutError') return new ProbeError('timeout', 'failed');
  if (name === 'NotFound' || name === 'NoSuchKey' || status === 404) return new ProbeError('missing_object', 'failed');
  if (status === 403 || name === 'AccessDenied' || name === 'Forbidden') return new ProbeError('access_denied', 'failed');
  if (e && typeof e.code === 'string' && /^E[A-Z_]{2,30}$/.test(e.code)) return new ProbeError(`network_${e.code}`, 'failed');
  if (e && typeof e.code === 'string' && /^[0-9A-Z]{5}$/.test(e.code)) return new ProbeError(`pg_sqlstate_${e.code}`, 'failed');
  if (e && typeof e.message === 'string' && /timeout/i.test(e.message)) return new ProbeError('timeout', 'failed');
  return new ProbeError(`error_${name}${status ? `_${status}` : ''}`, 'failed');
}

function destroyBody(body) {
  try { if (body && typeof body.destroy === 'function') body.destroy(); } catch (_) { /* ignore */ }
}

async function sendWithTimeout(s3, command, ms) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try {
    return await s3.send(command, { abortSignal: ac.signal });
  } finally {
    clearTimeout(t);
  }
}

/** Ranged GET with response validation BEFORE the body is consumed, and a hard byte cap. */
async function rangedGet(s3, GetObjectCommand, key, start, end, objectBytes, ctx, ms) {
  ctx.requests++;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), ms);
  let res;
  try {
    res = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key, Range: `bytes=${start}-${end}` }),
      { abortSignal: ac.signal });
    const status = res.$metadata && res.$metadata.httpStatusCode;
    if (status !== 206) throw new ProbeError(`range_not_honoured_status_${status}`, 'indeterminate');
    const m = /^bytes (\d+)-(\d+)\/(\d+|\*)$/.exec(res.ContentRange || '');
    if (!m) throw new ProbeError('range_missing_or_invalid_content_range', 'indeterminate');
    const [rs, re, total] = [Number(m[1]), Number(m[2]), m[3]];
    if (rs !== start || re < rs || re > end || (total !== '*' && Number(total) !== objectBytes)) {
      throw new ProbeError('range_content_range_mismatch', 'indeterminate');
    }
    const expected = re - rs + 1;
    if (res.ContentLength != null && res.ContentLength !== expected) {
      throw new ProbeError('range_content_length_mismatch', 'indeterminate');
    }
    const chunks = [];
    let got = 0;
    for await (const c of res.Body) {
      const chunk = Buffer.isBuffer(c) ? c : Buffer.from(c);
      if (got + chunk.length > expected) {
        ctx.bytesRead += expected - got;
        throw new ProbeError('range_body_exceeds_content_range', 'indeterminate');
      }
      chunks.push(chunk);
      got += chunk.length;
    }
    ctx.bytesRead += got;
    if (got !== expected) throw new ProbeError('range_body_short', 'indeterminate');
    return Buffer.concat(chunks, got);
  } catch (e) {
    throw errorCode(e);
  } finally {
    clearTimeout(timer);
    if (res) destroyBody(res.Body);
  }
}

async function inspectObject(sdk, s3, row, opts, remainingMs) {
  const ctx = { requests: 0, bytesRead: 0 };
  const ms = () => Math.max(1, Math.min(opts.requestTimeoutMs, remainingMs()));
  const base = { title: row.title, bookId: row.id, keyFingerprint: fingerprint(row.k),
                 mapMaxTimedEndSeconds: row.map_end == null ? null : round1(Number(row.map_end)) };
  try {
    ctx.requests++;
    const head = await sendWithTimeout(s3, new sdk.HeadObjectCommand({ Bucket: BUCKET, Key: row.k }), ms());
    const size = head.ContentLength;
    if (!Number.isSafeInteger(size) || size <= 0) {
      return { ...base, ...ctxOut(ctx), analysed: false, objectBytes: size ?? null, classification: 'indeterminate',
               reasons: [size === 0 ? 'empty_object' : 'head_without_content_length'], signals: [] };
    }
    const w1 = Math.min(size, 65536, opts.maxBytes);
    let buf = await rangedGet(s3, sdk.GetObjectCommand, row.k, 0, w1 - 1, size, ctx, ms());
    let a = analyzeLeadingBytes(buf, 0, size);
    // A second, bounded window is fetched only when the first one ended too early:
    // tags larger than the window, a frame scan cut by the window end, or a VBR header
    // cut by the window end.
    const short = buf.length < size;
    const needsSecond = a.reasons.includes('needs_window_at_audio_start') ||
      (short && a.format === 'unrecognized' && a.audioStart != null && a.audioStart + FRAME_SCAN_LIMIT > buf.length) ||
      (short && a.reasons.includes('vbr_header_truncated'));
    if (needsSecond) {
      const start = a.frame ? a.frame.offset : a.audioStart;
      const len = Math.min(16384, size - start, opts.maxBytes - ctx.bytesRead);
      if (len < 1024) {
        a = { ...a, reasons: [...a.reasons.filter((r) => r !== 'needs_window_at_audio_start'), 'byte_budget_exhausted'] };
      } else {
        const first = a;
        buf = await rangedGet(s3, sdk.GetObjectCommand, row.k, start, start + len - 1, size, ctx, ms());
        a = analyzeLeadingBytes(buf, start, size);
        a.id3 = first.id3;
        a.audioStart = first.audioStart; // payload is measured from the end of the tags
        a.secondWindow = true;
      }
    }
    const c = classify(a, size, base.mapMaxTimedEndSeconds);
    return { ...base, ...ctxOut(ctx), analysed: true, objectBytes: size, contentType: sanitizeType(head.ContentType),
             secondWindow: !!a.secondWindow, format: a.format, id3Tags: a.id3.length, audioStart: a.audioStart, firstFrame: a.frame, vbrHeader: a.vbr,
             ...c, runtimeSeekability: 'NOT_TESTED' };
  } catch (e) {
    const pe = errorCode(e);
    return { ...base, ...ctxOut(ctx), analysed: false, classification: pe.category, reasons: [pe.code], signals: [],
             runtimeSeekability: 'NOT_TESTED' };
  }
}
const ctxOut = (ctx) => ({ requests: ctx.requests, bytesRead: ctx.bytesRead });
const sanitizeType = (t) => (typeof t === 'string' ? t.replace(/[^A-Za-z0-9.+/-]/g, '').slice(0, 40) : null);

// ── database (read-only, bounded) ───────────────────────────────────────────
const MAP_END_SQL = `(SELECT max(CASE WHEN jsonb_typeof(e) = 'object'
                                   AND jsonb_typeof(e->'startTime') = 'number'
                                   AND jsonb_typeof(e->'endTime') = 'number'
                              THEN CASE WHEN (e->'startTime')::numeric >= 0
                                         AND (e->'endTime')::numeric > (e->'startTime')::numeric
                                        THEN (e->'endTime')::numeric END END)
     FROM sync_maps sm
     CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(sm.phrases) = 'array'
                                                  THEN sm.phrases ELSE '[]'::jsonb END) e
     WHERE sm."bookId" = b.id)`;

async function selectBooks(pg, opts) {
  const db = new pg.Client({
    host: process.env.DB_HOST || 'db',
    port: parseInt(process.env.DB_PORT || '5432', 10),
    user: process.env.DB_USER || 'noetia',
    password: process.env.DB_PASS,
    database: process.env.DB_NAME || 'noetia',
    application_name: 'nem027-a1-audio-header-check',
    connectionTimeoutMillis: 5000,
    statement_timeout: 15000,
    query_timeout: 20000,
    options: '-c default_transaction_read_only=on -c lock_timeout=2000',
  });
  await db.connect();
  try {
    await db.query('BEGIN TRANSACTION READ ONLY');
    const counts = (await db.query(`SELECT count(*)::int AS books,
        count(*) FILTER (WHERE "audioStreamKey" IS NOT NULL)::int AS with_stream_key,
        count(*) FILTER (WHERE "audioStreamKey" LIKE 'http%')::int AS http_keys,
        count(*) FILTER (WHERE "audioStreamKey" IS NOT NULL AND "audioStreamKey" NOT LIKE 'http%')::int AS object_keys
      FROM books`)).rows[0];
    const where = `b."audioStreamKey" IS NOT NULL AND b."audioStreamKey" NOT LIKE 'http%'`;
    const rows = opts.bookIds.length
      ? (await db.query(`SELECT b.id, b.title, b."audioStreamKey" AS k, ${MAP_END_SQL} AS map_end
           FROM books b WHERE ${where} AND b.id = ANY($1::uuid[]) ORDER BY b.title, b.id LIMIT $2`,
           [opts.bookIds, opts.maxObjects])).rows
      : (await db.query(`SELECT b.id, b.title, b."audioStreamKey" AS k, ${MAP_END_SQL} AS map_end
           FROM books b WHERE ${where} ORDER BY b.title, b.id LIMIT $1 OFFSET $2`,
           [opts.maxObjects, opts.offset])).rows;
    await db.query('ROLLBACK');
    return { counts, rows };
  } finally {
    await db.end().catch(() => {});
  }
}

// ── main ────────────────────────────────────────────────────────────────────
async function main(argv) {
  const started = Date.now();
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (e) {
    if (e instanceof UsageError) { process.stderr.write(`usage error: ${e.message}\n`); return 2; }
    throw e;
  }
  const remainingMs = () => opts.deadlineMs - (Date.now() - started);
  const sdk = require('@aws-sdk/client-s3');
  const pg = require('pg');

  let sel;
  try {
    sel = await selectBooks(pg, opts);
  } catch (e) {
    process.stderr.write(`aborted: database step failed (${errorCode(e).code})\n`);
    return 3;
  }

  const useSsl = process.env.MINIO_USE_SSL === 'true';
  const s3 = new sdk.S3Client({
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

  const results = new Array(sel.rows.length);
  let next = 0;
  let done = 0;
  async function worker() {
    while (next < sel.rows.length) {
      const i = next++;
      const row = sel.rows[i];
      if (remainingMs() <= 0) {
        results[i] = { title: row.title, bookId: row.id, keyFingerprint: fingerprint(row.k), requests: 0, bytesRead: 0, analysed: false,
                       classification: 'skipped', reasons: ['deadline_reached'], signals: [], runtimeSeekability: 'NOT_TESTED' };
      } else {
        results[i] = await inspectObject(sdk, s3, row, opts, remainingMs);
      }
      done++;
      process.stderr.write(`progress ${done}/${sel.rows.length}\n`);
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(opts.concurrency, sel.rows.length || 1) }, worker));
  } finally {
    try { s3.destroy(); } catch (_) { /* ignore */ }
  }

  const by = (c) => results.filter((r) => r.classification === c).length;
  const ru = process.resourceUsage();
  const summary = {
    tool: TOOL_REVISION,
    readOnly: true,
    runtimeSeekability: 'NOT_TESTED — classifications describe packaging metadata only',
    options: { ...opts, bookIds: opts.bookIds.length },
    eligible: sel.counts,
    selected: sel.rows.length,
    inspected: results.filter((r) => r.analysed).length,
    consistent: by('consistent'),
    suspect: by('suspect_packaging_anomaly'),
    indeterminate: by('indeterminate'),
    indeterminateAfterAnalysis: results.filter((r) => r.classification === 'indeterminate' && r.analysed).length,
    indeterminateTransfer: results.filter((r) => r.classification === 'indeterminate' && !r.analysed).length,
    unsupported: by('unsupported_format'),
    failed: by('failed'),
    skipped: by('skipped'),
    requestsTotal: results.reduce((s, r) => s + (r.requests || 0), 0),
    bytesReadTotal: results.reduce((s, r) => s + (r.bytesRead || 0), 0),
    durationMs: Date.now() - started,
    resource: { maxRssMiB: Math.round(ru.maxRSS / 1024), userCpuMs: Math.round(ru.userCPUTime / 1000) },
  };
  process.stdout.write(`${JSON.stringify({ summary, rows: results }, null, 1)}\n`);
  return 0;
}

module.exports = { parseArgs, readId3, parseFrameHeader, findFirstFrame, readVbrHeader, analyzeLeadingBytes, classify, rangedGet, UsageError };

if (process.env.NEM027_A1_LIBRARY_MODE !== '1') {
  main(process.argv.slice(2)).then(
    (code) => { process.exitCode = code; },
    (e) => { process.stderr.write(`aborted: ${errorCode(e).code}\n`); process.exitCode = 3; },
  );
}
