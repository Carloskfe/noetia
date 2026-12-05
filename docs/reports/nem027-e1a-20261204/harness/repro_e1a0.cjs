// NEM-027 E-1A E1A-0 — executable reproductions of current-main behaviour (read-only).
// Transpiles the REAL application modules in memory (TypeScript compiler passed as argv[2], used read-only; not a
// dependency of the repository) and evaluates them on small fixtures. External runtime modules (react, expo-av) are
// stubbed because only pure exported functions are exercised.
// usage: node repro_e1a0.cjs <typescript-module-dir> <repo-root>
'use strict';
const fs = require('fs'), path = require('path'), Module = require('module');
const ts = require(process.argv[2]); const root = process.argv[3];
function load(rel, stubs = {}) {
  const src = fs.readFileSync(path.join(root, rel), 'utf8');
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React } }).outputText;
  const m = new Module(rel); m.filename = path.join(root, rel); m.paths = [];
  m.require = (id) => { if (id in stubs) return stubs[id]; throw new Error('unexpected import ' + id); };
  m._compile(js, m.filename); return m.exports;
}
const web = load('services/web/lib/reader-utils.ts');
const mob = load('services/mobile/src/hooks/useAudioPlayer.ts', { react: { useCallback: (f) => f, useEffect() {}, useRef: () => ({}), useState: (v) => [v, () => {}] }, 'expo-av': { Audio: {} } });
// fixture: chapter heading, narrated phrase, two consecutive unmatched (exception, 0/0), narrated, next chapter
const P = [
  { index: 0, text: 'Capítulo 1', startTime: 0, endTime: 0, type: 'heading' },
  { index: 1, text: 'narrada A', startTime: 10, endTime: 14, type: 'text' },
  { index: 2, text: 'sin emparejar 1', startTime: 0, endTime: 0, type: 'text', exception: true },
  { index: 3, text: 'sin emparejar 2', startTime: 0, endTime: 0, type: 'text', exception: true },
  { index: 4, text: 'narrada B', startTime: 20, endTime: 26, type: 'text' },
  { index: 5, text: 'Capítulo 2', startTime: 0, endTime: 0, type: 'heading' },
  { index: 6, text: 'narrada C', startTime: 30, endTime: 35, type: 'text' },
];
const out = [];
const rec = (id, claim, observed, expectApproved) => out.push({ id, claim, observed, approved_rule_expectation: expectApproved });
rec('R1', 'web: selecting an unmatched phrase seeks to 0 (D-1 expects the nearest preceding narrated phrase)', [2, 3].map((i) => ({ phrase: i, webSeekTarget: web.seekToPhrase(P, i) })), 'phrase 1 (start 10)');
rec('R2', 'web: highlight after that seek resolves to no phrase / beginning', { activeAfterSeek: web.activePhraseForPlayback(P, web.seekToPhrase(P, 2)) }, 'phrase 1');
rec('R3', 'web: universal offset applied to every narrated phrase', { PHRASE_SYNC_OFFSET_SECONDS: web.PHRASE_SYNC_OFFSET_SECONDS, seekTargets: [1, 4, 6].map((i) => [i, web.seekToPhrase(P, i)]), highlightAt20_1: web.activePhraseForPlayback(P, 20.1) }, 'no universal constant (measured, scoped model or none)');
rec('R4', 'mobile: seekToPhrase uses raw startTime (no offset); unmatched -> 0', { mobileSeekMillisFor: [1, 2].map((i) => [i, (P[i].startTime ?? 0) * 1000]), note: 'useAudioPlayer.seekToPhrase = setPositionAsync(startTime*1000); evaluated from source, the hook itself needs expo-av' }, 'D-1 for unmatched; same resolution rule as web');
rec('R5', 'web vs mobile highlight differ at the same position', { position: 20.1, web: web.activePhraseForPlayback(P, 20.1), mobile: mob.findActivePhraseIndex(P, 20.1) }, 'identical');
rec('R6', 'mobile: highlight before the first narrated phrase returns 0 (a heading), web returns -1', { at5: { web: web.activePhraseForPlayback(P, 5), mobile: mob.findActivePhraseIndex(P, 5) } }, 'defined, identical behaviour');
fs.writeFileSync(process.argv[4] || '/dev/stdout', JSON.stringify(out, null, 1) + '\n');
