// NEM-027 C/D-2 — run the unchanged v1 aligner. usage: node run_v1.js <v1-build-dir> <in.json> <out.json>
// in.json: {phrases:[SyncPhrase], words:[{word,start,end}]} or {phrases, vtt:"<WEBVTT text>"}
const fs = require('fs'), path = require('path');
const [dir, inp, outp] = process.argv.slice(2);
const { alignPhrases } = require(path.join(dir, 'phrase-aligner.js'));
const { parseVtt } = require(path.join(dir, 'whisper-parser.js'));
const j = JSON.parse(fs.readFileSync(inp, 'utf8'));
const words = j.words || parseVtt(j.vtt);
const t0 = process.hrtime.bigint();
const r = alignPhrases(j.phrases, words);
const ms = Number(process.hrtime.bigint() - t0) / 1e6;
fs.writeFileSync(outp, JSON.stringify({ phrases: r.phrases, stats: { coverage: r.stats.coverage, exceptionCount: (r.stats.exceptionPhrases || []).length }, alignMs: ms, words: j.words ? undefined : words }));
