#!/usr/bin/env node
// NEM-027 Checkpoint B — PA-A1-02 qualification: Xing/Info/VBRI parsing must stay inside the
// first audio frame. Library-mode, synthetic buffers only (no network, no storage, no DB).
// Compares the A.1-qualified tool (checkpoint-a1-qualified/) with the corrected tool.
// usage: node pa-a1-02-frame-bounds.js   (exit 0 = every expectation met)
'use strict';
process.env.NEM027_A1_LIBRARY_MODE = '1';
const path = require('path');
const H = path.join(__dirname, '..', '..');
const corrected = require(path.join(H, 'prod-readonly-audio-header-check.js'));
const a1 = require(path.join(H, 'checkpoint-a1-qualified', 'prod-readonly-audio-header-check.js'));

// MPEG-2 Layer III, 8 kb/s, 24 kHz, mono, no CRC: frame length = floor(72*8000/24000) = 24 bytes.
// Side info (MPEG-2 mono) = 9, so a Xing/Info tag sits at frame+13 and its frame-count field at
// frame+21..25, which CROSSES the 24-byte frame end into the next frame header.
const SHORT = [0xff, 0xf3, 0x14, 0xc0];
// MPEG-1 Layer III, 128 kb/s, 44.1 kHz, stereo, no CRC: 417 bytes; side info 32 -> tag at +36.
const LONG = [0xff, 0xfb, 0x90, 0x00];

function frames(hdr, len, count) {
  const b = Buffer.alloc(len * count);
  for (let i = 0; i < count; i++) Buffer.from(hdr).copy(b, i * len);
  return b;
}

const cases = [];

{ // A: Info header whose frame/byte fields would cross the end of a 24-byte first frame
  const b = frames(SHORT, 24, 4);
  b.write('Info', 13, 'latin1');
  b.writeUInt32BE(3, 17); // flags: frames + bytes present
  b[21] = 0; b[22] = 0; b[23] = 0x10; // bytes 21..23 of the field are inside the frame; 24.. is the next header
  cases.push({ id: 'A_fields_cross_frame_end', buf: b,
    expectA1: { status: 'present' }, // A.1 reads the next frame's header bytes as counts
    expectNow: { status: 'malformed', reason: 'vbr_fields_exceed_frame' } });
}
{ // B: no tag in frame 1; the bytes 'VBRI' appear at frame1+36, i.e. inside frame 2's payload
  const b = frames(SHORT, 24, 4);
  b.write('VBRI', 36, 'latin1');
  b.writeUInt32BE(0x1234, 40); // arbitrary nonzero payload
  cases.push({ id: 'B_vbri_tag_in_next_frame', buf: b,
    expectA1: { status: 'present', type: 'VBRI' },
    expectNow: { status: 'absent' } });
}
{ // C: control — a well-formed Info header that fits inside a 417-byte MPEG-1 frame
  const b = frames(LONG, 417, 3);
  b.write('Info', 36, 'latin1');
  b.writeUInt32BE(3, 40);
  b.writeUInt32BE(1000, 44);
  b.writeUInt32BE(417000, 48);
  cases.push({ id: 'C_control_info_inside_frame', buf: b,
    expectA1: { status: 'present', frames: 1000, bytes: 417000 },
    expectNow: { status: 'present', frames: 1000, bytes: 417000 } });
}
{ // D: buffer ends inside the first frame before the fields -> truncated (not malformed)
  const full = frames(LONG, 417, 3);
  full.write('Info', 36, 'latin1');
  full.writeUInt32BE(3, 40);
  const b = full.subarray(0, 46);
  cases.push({ id: 'D_buffer_ends_inside_frame', buf: b, frameFromFull: full,
    expectA1: { status: 'truncated' },
    expectNow: { status: 'truncated' } });
}

function sub(actual, want) {
  return Object.entries(want).every(([k, v]) => actual && actual[k] === v);
}
let ok = true;
for (const c of cases) {
  const src = c.frameFromFull || c.buf;
  const f = corrected.findFirstFrame(src, 0);
  if (!f || !f.confirmed) { console.log(`FAIL ${c.id}: fixture frame not confirmed`); ok = false; continue; }
  const rA1 = a1.readVbrHeader(c.buf, f.frame);
  const rNow = corrected.readVbrHeader(c.buf, f.frame);
  const pA1 = sub(rA1, c.expectA1), pNow = sub(rNow, c.expectNow);
  console.log(`${pA1 && pNow ? 'PASS' : 'FAIL'} ${c.id} (first frame len ${f.frame.len})`);
  console.log(`     A.1      expected ${JSON.stringify(c.expectA1)} actual ${JSON.stringify(rA1)}`);
  console.log(`     corrected expected ${JSON.stringify(c.expectNow)} actual ${JSON.stringify(rNow)}`);
  ok = ok && pA1 && pNow;
}
console.log('RESULT:', ok ? 'ALL PASS' : 'MISMATCH');
process.exit(ok ? 0 : 1);
