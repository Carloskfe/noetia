'use strict';
// NEM-027 C/D-2 — P-1 classification of a local file reading ONLY its leading bytes (PA-CD-07).
// Replaces the C/D-1 wrapper that read the whole file. Uses the qualified P-1 parser in library mode.
// usage: node p1_leading.js <file>   -> {"classification","bytesRead","objectBytes"}
process.env.NEM027_A1_LIBRARY_MODE = '1';
const fs = require('fs');
const path = require('path');
const p1 = require(path.join(__dirname, '..', 'prod-readonly-audio-header-check.js'));
const file = process.argv[2];
const size = fs.statSync(file).size;
const n = Math.min(size, 65536);
const buf = Buffer.alloc(n);
const fd = fs.openSync(file, 'r');
let got = 0;
while (got < n) { const r = fs.readSync(fd, buf, got, n - got, got); if (r === 0) break; got += r; }
fs.closeSync(fd);
const a = p1.analyzeLeadingBytes(buf.subarray(0, got), 0, size);
console.log(JSON.stringify({ classification: p1.classify(a, size, null).classification, bytesRead: got, objectBytes: size }));
