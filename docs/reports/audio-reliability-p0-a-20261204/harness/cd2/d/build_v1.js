// NEM-027 C/D-2 — transpile the UNCHANGED v1 aligner and VTT parser (services/api/src/ingestion at 8f2f294)
// to CommonJS with the repository's existing TypeScript compiler. Records source sha256 for provenance.
// usage: node build_v1.js <repo-root> <typescript-module-dir> <out-dir>
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const [repo, tsDir, out] = process.argv.slice(2);
const ts = require(tsDir);
fs.mkdirSync(out, { recursive: true });
const manifest = {};
for (const f of ['phrase-aligner.ts', 'whisper-parser.ts']) {
  const src = fs.readFileSync(path.join(repo, 'services/api/src/ingestion', f), 'utf8');
  manifest[f] = crypto.createHash('sha256').update(src).digest('hex');
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  if (/require\(["']\.\.\/books/.test(js)) throw new Error('unexpected runtime import in ' + f);
  fs.writeFileSync(path.join(out, f.replace('.ts', '.js')), js);
}
manifest.typescript = ts.version;
fs.writeFileSync(path.join(out, 'v1-build.json'), JSON.stringify(manifest, null, 1));
console.log(JSON.stringify(manifest));
