'use strict';
// NEM-027 A.1 — before/after evidence only. Extracts parse() from the ORIGINAL Checkpoint A
// tool (harness/checkpoint-a-original/...) WITHOUT executing the rest of it (no DB, no S3),
// and applies it to the first 64 KiB of each local fixture, as the original did.
// usage: node original-parser-on-fixtures.js <original-tool.js> <fixture-dir>
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(process.argv[2], 'utf8');
const start = src.indexOf('const SR = ');
const end = src.indexOf('(async () => {');
const parse = new Function(`${src.slice(start, end)}; return parse;`)();
const dir = process.argv[3];
for (const f of fs.readdirSync(dir).sort()) {
  const all = fs.readFileSync(path.join(dir, f));
  let r;
  try {
    r = parse(all.subarray(0, 65536), all.length);
    r.suspectConcatenated = r.declaredShareOfObject !== null && r.declaredShareOfObject !== undefined && r.declaredShareOfObject < 0.95;
  } catch (e) { r = { threw: e.name + ': ' + e.message.slice(0, 60) }; }
  console.log(JSON.stringify({ fixture: f, ...r }));
}
