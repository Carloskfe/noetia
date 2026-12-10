/**
 * NEM-027 E-1A-NI: identity validation (PA-NI-01) and reader transport decisions.
 *
 * Expected values come from hand-authored vectors, committed before the code existed:
 *   docs/reports/nem027-e1a-ni-20261205/vectors/integration_vectors.json
 * The web and mobile copies differ only in the import paths.
 */
import * as fs from 'fs';
import * as path from 'path';
import { createPhraseNavigator } from '../../../src/lib/phrase-navigation';
import { decideTransport, timeSkipTarget, transportControls } from '../../../src/lib/reader-navigation';

const REPO = path.resolve(__dirname, '../../../../..');
const VEC = path.join(REPO, 'docs/reports/nem027-e1a-ni-20261205/vectors/integration_vectors.json');

type Json = any; // vector JSON is untyped by design

function decode(v: Json): Json {
  if (Array.isArray(v)) return v.map(decode);
  if (v && typeof v === 'object') {
    if ('$num' in v) return Number(v.$num);
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, decode(x)]));
  }
  return v;
}
function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object') {
    Object.freeze(o);
    Object.values(o as object).forEach(deepFreeze);
  }
  return o;
}

const V = deepFreeze(decode(JSON.parse(fs.readFileSync(VEC, 'utf8'))));
const nav = (f: string) => createPhraseNavigator(V.fixtures[f]);
const named = (xs: Json[]): Array<[string, Json]> =>
  xs.map((v) => [v.map((x: Json) => (typeof x === 'number' ? String(x) : JSON.stringify(x))).join(' '), v]);

function tuple(o: Json): Json[] {
  if (o.kind === 'target') return ['target', o.target.position, o.rule];
  if (o.rule === 'invalid-identity') return ['invalid', o.position, o.rule, o.fault];
  return o.kind === 'invalid' ? ['invalid', null, o.rule, null] : [o.kind, null, o.rule];
}
function checkIdentity(f: string, o: Json) {
  if (o.kind !== 'target') {
    expect(o.target).toBeUndefined();
    return;
  }
  expect(Number.isInteger(o.target.phraseIndex)).toBe(true);
  expect(o.target.phraseIndex).toBe(V.fixtures[f][o.target.position].index);
}

describe('mirrored modules', () => {
  it.each(['phrase-navigation.ts', 'reader-navigation.ts'])('%s is byte-identical on web and mobile', (file) => {
    const web = fs.readFileSync(path.join(REPO, 'services/web/lib', file));
    const mobile = fs.readFileSync(path.join(REPO, 'services/mobile/src/lib', file));
    expect(web.equals(mobile)).toBe(true);
  });
});

describe('PA-NI-01 canonical identity', () => {
  it.each(named(V.select))('select %s', (_n, [f, i, want]) => {
    const o = nav(f).resolveSelection(i);
    expect(tuple(o)).toEqual(want);
    checkIdentity(f, o);
  });
  it.each(named(V.step))('step %s', (_n, [f, cur, dir, want]) => {
    const o = nav(f).stepNarrated(cur, dir);
    expect(tuple(o)).toEqual(want);
    checkIdentity(f, o);
  });
  it.each(named(V.availability))('availability %s', (_n, [f, cur, want]) => {
    const a = nav(f).availability(cur);
    expect([a.controls, a.backward, a.forward]).toEqual(want);
  });
  it.each(named(V.saved))('saved %s', (_n, [f, saved, want]) => {
    const o = nav(f).resolveSavedIndex(saved);
    expect(tuple(o)).toEqual(want);
    checkIdentity(f, o);
  });
  it('keeps array position and canonical index distinct', () => {
    expect(nav('Offset').resolveSelection(2)).toMatchObject({ target: { position: 2, phraseIndex: 102 } });
  });
});

describe('transport decisions', () => {
  it.each(named(V.transport))('%s', (_n, [f, mode, cur, dir, [action, position]]) => {
    const d: Json = decideTransport(nav(f), mode, cur, dir);
    expect([d.action, d.target ? d.target.position : null]).toEqual([action, position]);
  });
  it.each(named(V.controls))('controls %s', (_n, [f, mode, cur, want]) => {
    const c = transportControls(nav(f), mode, cur);
    expect([c.kind, c.backward, c.forward]).toEqual(want);
  });
  it('a direction is enabled exactly when pressing it would do something', () => {
    for (const f of Object.keys(V.fixtures)) {
      for (const mode of ['text-only', 'hybrid', 'audio-only'] as const) {
        for (let cur = -1; cur <= V.fixtures[f].length; cur++) {
          const c = transportControls(nav(f), mode, cur);
          expect(c.backward).toBe(decideTransport(nav(f), mode, cur, -1).action !== 'none');
          expect(c.forward).toBe(decideTransport(nav(f), mode, cur, 1).action !== 'none');
        }
      }
    }
  });
  it.each(named(V.timeSkip))('time skip %s', (_n, [pos, dir, interval, duration, want]) => {
    expect(timeSkipTarget(pos, dir, interval, duration)).toBe(want);
  });
});
