/**
 * NEM-027 E-1A-N: phrase navigation qualification.
 *
 * Expected outcomes come from hand-authored vector files written from the PO
 * decision text before the implementation existed:
 *   docs/reports/nem027-e1a-n-20261205/vectors/navigation_vectors_e1an.json
 *   docs/reports/nem027-e1a-n-20261205/vectors/upstream-resolution.json
 *   docs/reports/nem027-e1a-n-20261205/vectors/upstream/*.json  (PR #99 @ 95e1c8d, verbatim)
 * Nothing here derives an expected value from the module under test.
 *
 * The web and mobile copies of this spec differ only in THIS_COPY / OTHER_COPY / the import.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import {
  classifyPhrase,
  createPhraseNavigator,
  navigationAvailability,
  resolveSelection,
  stepNarrated,
  NARRATED_STEP,
  PhraseNavigator,
} from '../../../src/lib/phrase-navigation';

const REPO = path.resolve(__dirname, '../../../../..');
const THIS_COPY = 'services/mobile/src/lib/phrase-navigation.ts';
const OTHER_COPY = 'services/web/lib/phrase-navigation.ts';
const VEC = path.join(REPO, 'docs/reports/nem027-e1a-n-20261205/vectors');

// ── loading ──────────────────────────────────────────────────────────────────

type Json = any; // vector JSON is untyped by design

function decode(v: Json): Json {
  if (Array.isArray(v)) return v.map(decode);
  if (v && typeof v === 'object') {
    const keys = Object.keys(v);
    if (keys.length === 1 && keys[0] === '$num') {
      const map: Record<string, number> = { NaN: NaN, Infinity: Infinity, '-Infinity': -Infinity };
      if (!(v.$num in map)) throw new Error(`bad $num ${v.$num}`);
      return map[v.$num];
    }
    const out: Record<string, Json> = {};
    for (const k of keys) out[k] = decode(v[k]);
    return out;
  }
  return v;
}

function readRaw(rel: string): Buffer {
  return fs.readFileSync(path.join(VEC, rel));
}
function load(rel: string): Json {
  return decode(JSON.parse(readRaw(rel).toString('utf8')));
}

function rows(xs: Json[], name: (v: Json) => string): Array<[string, Json]> {
  return xs.map((v) => [name(v), v] as [string, Json]);
}

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o as object)) deepFreeze((o as Record<string, unknown>)[k]);
  }
  return o;
}

const E1AN = load('navigation_vectors_e1an.json');
const RES = load('upstream-resolution.json');
const V1 = load('upstream/navigation_vectors.json');
const V2 = load('upstream/navigation_vectors_v2.json');

const UPSTREAM_SHA256: Record<string, string> = {
  'upstream/navigation_vectors.json': 'dbf491931e69477782c863e3bf583c8306594b70b3024de40a33a79a91159396',
  'upstream/navigation_vectors_v2.json': '97a307c087e2c8c920d4a2ef08d0484f22b71b2de80cbd5ca57013f9402f773b',
};

// Outcome -> comparable tuple [kind, position|null, rule, startTime|null]
function tuple(o: Json): [string, number | null, string, number | null] {
  if (o.kind === 'target') return [o.kind, o.target.position, o.rule, o.target.startTime];
  return [o.kind, null, o.rule, null];
}

const ALL_FIXTURES: Array<[string, Json[]]> = [
  ...Object.entries(E1AN.fixtures as Record<string, Json[]>).map(([k, v]) => [`e1an:${k}`, v] as [string, Json[]]),
  ...Object.entries(V1.fixtures as Record<string, Json[]>).map(([k, v]) => [`v1:${k}`, v] as [string, Json[]]),
  ...Object.entries(V2.fixtures as Record<string, Json[]>).map(([k, v]) => [`v2:${k}`, v] as [string, Json[]]),
];
for (const [, f] of ALL_FIXTURES) deepFreeze(f);

// ── provenance ───────────────────────────────────────────────────────────────

describe('provenance', () => {
  it.each(Object.entries(UPSTREAM_SHA256))('%s is the verbatim PR #99 (95e1c8d) file', (rel, sha) => {
    expect(crypto.createHash('sha256').update(readRaw(rel)).digest('hex')).toBe(sha);
  });

  it('web and mobile copies of the module are byte-identical', () => {
    const a = fs.readFileSync(path.join(REPO, THIS_COPY));
    const b = fs.readFileSync(path.join(REPO, OTHER_COPY));
    expect(a.equals(b)).toBe(true);
  });

  it('every one of the 14 mission categories has at least one hand-authored vector or test', () => {
    const cats = new Set<number>();
    for (const sec of ['select', 'step', 'availability']) {
      for (const v of E1AN[sec]) for (const c of v.cat) cats.add(c);
    }
    cats.add(13); // determinism: describe('determinism') below
    cats.add(14); // seek-to-zero: describe('no accidental seek-to-zero') below, plus tagged vectors
    for (let c = 1; c <= 14; c++) expect(cats.has(c)).toBe(true);
  });
});

// ── E-1A-N hand-authored vectors ─────────────────────────────────────────────

describe('E-1A-N vectors: selection', () => {
  it.each(rows(E1AN.select, (v) => `${v.f} i=${String(v.i)}`))('%s', (_n, v: Json) => {
    const fx = E1AN.fixtures[v.f];
    const out = resolveSelection(fx, v.i);
    expect(tuple(out)).toEqual(v.expect);
    if (out.kind === 'target') expect(out.target.phraseIndex).toBe(fx[out.target.position].index);
  });
});

describe('E-1A-N vectors: step', () => {
  it.each(rows(E1AN.step, (v) => `${v.f} cur=${String(v.cur)} dir=${String(v.dir)} mode=${String(v.mode)}`))(
    '%s',
    (_n, v: Json) => {
      const fx = E1AN.fixtures[v.f];
      const out = 'mode' in v ? stepNarrated(fx, v.cur, v.dir, v.mode) : stepNarrated(fx, v.cur, v.dir);
      expect(tuple(out)).toEqual(v.expect);
      if (out.kind === 'target') expect(out.target.phraseIndex).toBe(fx[out.target.position].index);
      if (out.kind === 'time-skip') expect(out.direction).toBe(v.dir);
    },
  );
});

describe('E-1A-N vectors: availability', () => {
  it.each(rows(E1AN.availability, (v) => `${v.f} cur=${String(v.cur)} mode=${String(v.mode)}`))(
    '%s',
    (_n, v: Json) => {
      const fx = E1AN.fixtures[v.f];
      const a = 'mode' in v ? navigationAvailability(fx, v.cur, v.mode) : navigationAvailability(fx, v.cur);
      expect([a.controls, a.backward, a.forward, a.rule]).toEqual(v.expect);
    },
  );
});

// ── upstream PR #99 vectors (verbatim + PO resolution of open cases) ─────────

function upstream(label: 'v1' | 'v2', doc: Json) {
  const res = RES[label];
  const key = (v: Json, sec: string) => (sec === 'select' ? `${v.f}|${v.i}` : `${v.f}|${v.cur}|${v.dir}`);
  for (const sec of ['select', 'step'] as const) {
    const resolved = new Map<string, Json>(res[sec].map((r: Json) => [key(r, sec), r]));
    describe(`upstream ${label} ${sec}`, () => {
      it.each(rows(doc[sec], (v) => `${v.f} ${key(v, sec)} ${v.expect[1]}`))('%s', (_n, v: Json) => {
        const fx = doc.fixtures[v.f];
        const out =
          sec === 'select' ? resolveSelection(fx, v.i) : stepNarrated(fx, v.cur, v.dir, v.mode ?? 'hybrid');
        const r = resolved.get(key(v, sec));
        if (r) {
          expect(v.expect[1]).toBe(r.was); // resolution matches the open upstream case exactly
          const [kind, pos, rule] = tuple(out);
          expect([kind, pos, rule]).toEqual(r.expect);
        } else {
          expect(String(v.expect[1])).not.toMatch(/^(UNDECIDED|PROPOSAL):/); // every open case is resolved
          const [kind, pos, rule] = tuple(out);
          expect([kind, pos, rule]).toEqual([RES.kind_for_verbatim_rules[v.expect[1]], v.expect[0], v.expect[1]]);
        }
        if (out.kind === 'target') expect(out.target.startTime).toBe(fx[out.target.position].startTime);
      });
    });
  }
}
upstream('v1', V1);
upstream('v2', V2);

// ── independent oracle (linear scans written from the rule text) ─────────────

function oracleNarrated(p: Json): boolean {
  if (!p || typeof p !== 'object') return false;
  if (p.type !== undefined && p.type !== 'text') return false;
  if (p.exception === true) return false;
  const s = p.startTime;
  const e = p.endTime;
  return typeof s === 'number' && typeof e === 'number' && Number.isFinite(s) && Number.isFinite(e) && s >= 0 && s < e;
}
function oracleStructural(p: Json): boolean {
  return !p || typeof p !== 'object' || (p.type !== undefined && p.type !== 'text');
}
function oracleStep(ph: Json[], cur: number, dir: 1 | -1): [string, number | null, string] {
  const nar: number[] = [];
  ph.forEach((p, i) => oracleNarrated(p) && nar.push(i));
  if (!nar.length) return ['unavailable', null, 'P-D:unavailable'];
  let start: number;
  let rule: string;
  if (oracleNarrated(ph[cur])) {
    start = cur;
    rule = 'D-2';
  } else if (!oracleStructural(ph[cur])) {
    const before = nar.filter((j) => j < cur);
    if (!before.length) return ['no-movement', null, 'P-A:no-movement'];
    start = before[before.length - 1];
    rule = 'U-3';
  } else {
    const after = nar.filter((j) => j > cur);
    if (!after.length) return ['no-movement', null, 'P-C:none-available'];
    start = after[0];
    rule = 'P-C';
  }
  // walk two narrated phrases one at a time, stopping at the edge
  let at = start;
  let moved = 0;
  for (let i = start + dir; i >= 0 && i < ph.length && moved < 2; i += dir) {
    if (oracleNarrated(ph[i])) {
      at = i;
      moved++;
    }
  }
  if (moved === 0) return ['no-movement', null, 'P-B:no-movement'];
  return ['target', at, moved === 2 ? rule : `${rule}+U-2`];
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}
function randomMap(r: () => number, n: number): Json[] {
  const out: Json[] = [];
  let t = 0;
  for (let i = 0; i < n; i++) {
    const x = r();
    if (x < 0.15) out.push({ index: i, type: 'heading', text: 'h', startTime: 0, endTime: 0 });
    else if (x < 0.25) out.push({ index: i, type: 'paragraph-break', text: '', startTime: 0, endTime: 0 });
    else if (x < 0.4) out.push({ index: i, type: 'text', text: 'u', startTime: 0, endTime: 0, exception: true });
    else if (x < 0.45) out.push({ index: i, type: 'text', text: 'z', startTime: t, endTime: t });
    else {
      const s = r() < 0.05 ? 0 : t; // occasional legitimate 0-second start
      t = s + 0.5 + r() * 3;
      out.push({ index: i, type: 'text', text: 'n', startTime: s, endTime: t });
    }
  }
  return out;
}

describe('agreement with an independent linear oracle (seeded random maps)', () => {
  it('matches for every position and direction on 300 maps', () => {
    const r = rng(20261205);
    let checked = 0;
    for (let m = 0; m < 300; m++) {
      const ph = randomMap(r, Math.floor(r() * 25));
      const nav = createPhraseNavigator(ph);
      for (let cur = 0; cur < ph.length; cur++) {
        for (const dir of [1, -1] as const) {
          expect(tuple(nav.stepNarrated(cur, dir)).slice(0, 3)).toEqual(oracleStep(ph, cur, dir));
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(5000);
  });
});

// ── determinism (category 13) ────────────────────────────────────────────────

describe('determinism', () => {
  it('repeated execution gives identical outcomes and never mutates input', () => {
    for (const [, fx] of ALL_FIXTURES) {
      const before = JSON.stringify(fx);
      const runs: string[] = [];
      for (let k = 0; k < 3; k++) {
        const nav = createPhraseNavigator(fx);
        const parts: Json[] = [];
        for (let cur = -1; cur <= fx.length; cur++) {
          parts.push(nav.resolveSelection(cur), nav.stepNarrated(cur, 1), nav.stepNarrated(cur, -1));
          parts.push(nav.availability(cur), nav.stepNarrated(cur, 1, 'audio-only'));
        }
        runs.push(JSON.stringify(parts));
      }
      expect(runs[1]).toBe(runs[0]);
      expect(runs[2]).toBe(runs[0]);
      expect(JSON.stringify(fx)).toBe(before); // frozen fixtures would also throw on write
    }
  });

  it('a navigator is a snapshot: mutating the source afterwards does not change answers', () => {
    const src: Json[] = JSON.parse(JSON.stringify(E1AN.fixtures.R));
    const nav = createPhraseNavigator(src);
    const before = JSON.stringify([nav.stepNarrated(3, 1), nav.resolveSelection(0)]);
    src[4].exception = true;
    src[3].startTime = 999;
    src.push({ index: 6, type: 'text', startTime: 20, endTime: 21 });
    expect(JSON.stringify([nav.stepNarrated(3, 1), nav.resolveSelection(0)])).toBe(before);
    expect(nav.length).toBe(6);
  });

  it('navigator object and its narrated order are frozen', () => {
    const nav = createPhraseNavigator(E1AN.fixtures.Q);
    expect(Object.isFrozen(nav)).toBe(true);
    expect(Object.isFrozen(nav.narratedPositions)).toBe(true);
    expect(nav.narratedPositions).toEqual([1, 2, 7, 10, 11, 12]);
  });
});

// ── no accidental seek-to-zero (category 14) ─────────────────────────────────

describe('no accidental seek-to-zero', () => {
  function everyOutcome(nav: PhraseNavigator, n: number): Json[] {
    const outs: Json[] = [];
    for (let cur = -1; cur <= n; cur++) {
      outs.push(nav.resolveSelection(cur), nav.stepNarrated(cur, 1), nav.stepNarrated(cur, -1));
    }
    return outs;
  }

  it.each(ALL_FIXTURES)('%s: every target is a narrated phrase carrying its own startTime', (_n, fx) => {
    for (const o of everyOutcome(createPhraseNavigator(fx), fx.length)) {
      if (o.kind !== 'target') {
        expect(o.target).toBeUndefined();
        continue;
      }
      const p = fx[o.target.position];
      expect(oracleNarrated(p)).toBe(true);
      expect(o.target.startTime).toBe(p.startTime);
      expect(o.target.phraseIndex).toBe(p.index);
      if (o.target.startTime === 0) expect(p.startTime === 0 && p.endTime > 0).toBe(true);
    }
  });

  it('a map whose only zero-time phrases are unmatched or structural never yields a 0 target', () => {
    for (const name of ['R', 'Tail', 'AllUnmatched', 'AllStructural', 'Empty', 'X']) {
      const fx = E1AN.fixtures[name];
      for (const o of everyOutcome(createPhraseNavigator(fx), fx.length)) {
        if (o.kind === 'target') expect(o.target.startTime).not.toBe(0);
      }
    }
  });
});

// ── classification and robustness ────────────────────────────────────────────

describe('classifyPhrase', () => {
  it.each([
    [{ type: 'text', startTime: 0, endTime: 1 }, 'narrated'],
    [{ startTime: 0, endTime: 1 }, 'narrated'],
    [{ type: 'text', startTime: 0, endTime: 0 }, 'unmatched'],
    [{ type: 'text', startTime: 1, endTime: 2, exception: true }, 'unmatched'],
    [{ type: 'text', startTime: 1, endTime: 2, exception: 'true' }, 'narrated'],
    [{ type: 'text', startTime: true, endTime: 2 }, 'unmatched'],
    [{ type: 'heading', startTime: 1, endTime: 2 }, 'structural'],
    [{ type: 'paragraph-break' }, 'structural'],
    [null, 'structural'],
    [42, 'structural'],
    ['text', 'structural'],
  ])('%j -> %s', (p, k) => {
    expect(classifyPhrase(p)).toBe(k);
  });
});

describe('robustness', () => {
  it('treats a non-array input as an empty map (P-D)', () => {
    const notArray = { length: 3 } as unknown as unknown[];
    expect(resolveSelection(notArray, 0)).toEqual({ kind: 'unavailable', rule: 'P-D:unavailable' });
    expect(createPhraseNavigator(notArray).length).toBe(0);
  });

  it('non-object entries are structural and are never targets', () => {
    // E-1A-NI: these ids were the strings 'a' and 'b'; PA-NI-01 rejects non-numeric identities.
    const ph = [null, { index: 1, startTime: 1, endTime: 2 }, 7, { index: 3, startTime: 2, endTime: 3 }];
    const nav = createPhraseNavigator(ph);
    expect(nav.kindAt(0)).toBe('structural');
    expect(nav.kindAt(2)).toBe('structural');
    expect(nav.kindAt(9)).toBeUndefined();
    expect(nav.resolveSelection(0)).toEqual({
      kind: 'target', rule: 'U-4', target: { position: 1, phraseIndex: 1, startTime: 1 },
    });
    expect(nav.stepNarrated(2, -1)).toEqual({
      kind: 'target', rule: 'P-C+U-2', target: { position: 1, phraseIndex: 1, startTime: 1 },
    });
  });

  it('the default mode is hybrid', () => {
    const fx = E1AN.fixtures.Q;
    expect(stepNarrated(fx, 1, 1)).toEqual(stepNarrated(fx, 1, 1, 'hybrid'));
    expect(navigationAvailability(fx, 1)).toEqual(navigationAvailability(fx, 1, 'hybrid'));
  });

  it('wrappers agree with the navigator', () => {
    const fx = E1AN.fixtures.Q;
    const nav = createPhraseNavigator(fx);
    for (let cur = 0; cur < fx.length; cur++) {
      expect(resolveSelection(fx, cur)).toEqual(nav.resolveSelection(cur));
      expect(stepNarrated(fx, cur, -1)).toEqual(nav.stepNarrated(cur, -1));
      expect(navigationAvailability(fx, cur)).toEqual(nav.availability(cur));
    }
  });

  it('step size is the approved two narrated phrases', () => {
    expect(NARRATED_STEP).toBe(2);
  });

  it('handles a 100k-phrase map at both edges', () => {
    const ph: Json[] = [];
    for (let i = 0; i < 100000; i++) {
      ph.push(i % 3 === 2 ? { index: i, type: 'paragraph-break' } : { index: i, startTime: i, endTime: i + 1 });
    }
    const nav = createPhraseNavigator(ph);
    expect(nav.stepNarrated(0, 1)).toMatchObject({ kind: 'target', target: { position: 3 } });
    expect(nav.stepNarrated(99999, -1)).toMatchObject({ kind: 'target', target: { position: 99996 } });
    expect(nav.stepNarrated(99999, 1)).toEqual({ kind: 'no-movement', rule: 'P-B:no-movement' });
  });
});

describe('readingIndexAt: where somebody reads, without any time (K-1)', () => {
  const text = (index: unknown, over = {}) => ({ index, type: 'text', startTime: 0, endTime: 0, ...over });
  const at = (list: unknown[]) => list.map((_, i) => createPhraseNavigator(list).readingIndexAt(i));

  it.each([
    ['no times at all', { startTime: undefined, endTime: undefined }], ['zero times', {}], ['end before start', { startTime: 9, endTime: 3 }],
    ['marked as not narrated', { exception: true }], ['narrated', { startTime: 3, endTime: 9 }], ['no type', { type: undefined }],
  ])('a phrase with %s can be read', (_n, over) => {
    expect(at([text(0), text(1, over), text(2)])).toEqual([0, 1, 2]);
  });

  it('a heading or a break stands for the text after it, and for nothing at the end of the book', () => {
    expect(at([text(0), text(1, { type: 'paragraph-break' }), text(2, { type: 'heading' }), text(3), text(4, { type: 'heading' })])).toEqual([0, 3, 3, 3, null]);
  });

  it('gives the canonical index, never the position', () => {
    expect(at([text(100), text(101), text(105)])).toEqual([100, 101, 105]);
  });

  it.each([['text', '1'], ['missing', undefined], ['fraction', 1.5], ['negative', -1], ['too large', 2147483648], ['a duplicate', 2]])(
    'an unsafe identity (%s) gives nothing: not the position, not a neighbour', (_n, index) => {
      expect(at([text(0), text(index), text(2)])[1]).toBeNull();
      expect(at([text(0), { ...text(9), type: 'heading', index: 50 }, text(index), text(60)])[1]).toBeNull();
    });

  it.each([[-1], [3], [1.5], ['1'], [null], [undefined], [NaN]])('%p is no position', (p) => {
    expect(createPhraseNavigator([text(0), text(1), text(2)]).readingIndexAt(p)).toBeNull();
  });

  it('changes nothing for the audio: a phrase without a time is still no target', () => {
    const nav = createPhraseNavigator([text(0), text(1, { startTime: 2, endTime: 4 }), text(2)]);
    expect(nav.narratedPositions).toEqual([1]);
    expect(nav.resolveSelection(2)).toMatchObject({ rule: 'D-1', target: { position: 1 } });
    expect(nav.resolveSelection(0)).toMatchObject({ kind: 'no-seek' });
  });
});
