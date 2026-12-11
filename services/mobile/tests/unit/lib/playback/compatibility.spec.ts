/** NEM-027 E-1A-S1: bundle-relation boundary. Cases from E-1A-R2 specs/bundle-relation.md. Mirrored. */
import { createHash } from 'crypto';
import { BundleRelation, canonicalJson, isValidDescriptor, NO_RELATIONS, RelationRegistry, resolveRestore } from '../../../../src/lib/playback/compatibility';
import type { BundleDescriptor, SavedReference } from '../../../../src/lib/playback/contracts';

const A: BundleDescriptor = {
  bundleId: 'BA', assetId: 'aA', assetSha256: 'a'.repeat(64), mapVersion: 'm', phraseSet: 'P1', timelineId: 'T1', qualifiedDurationSeconds: 600,
};
const B = { ...A, bundleId: 'BB', assetId: 'aB', assetSha256: 'b'.repeat(64), qualifiedDurationSeconds: 500 };
const X = { ...B, bundleId: 'BX' };
const rel = (over: Partial<BundleRelation> = {}): BundleRelation => ({
  from: A, to: B, kind: 'same_timeline', streams: ['audio'], evidenceId: 'K0-1', evidenceSha256: 'e'.repeat(64), ...over,
});
const digest = (s: string) => createHash('sha256').update(s).digest('hex');
const registry = (relations: BundleRelation[], approved = relations): RelationRegistry => ({
  relations, digest, approvedDigests: new Set(approved.map((r) => digest(canonicalJson(r)))),
});
const ref = (descriptor: BundleDescriptor, seconds: any = 120, stream: 'audio' | 'reading' = 'audio'): SavedReference => ({ descriptor, stream, seconds });
const reason = (r: RelationRegistry, s: SavedReference, to: BundleDescriptor) => {
  const o = resolveRestore(r, s, to);
  if (o.kind === 'restore') return 'RESTORED';
  expect(o.historicalReference).toBe(s); // preserved, not copied or altered
  expect(o).not.toHaveProperty('seconds');
  return o.reason;
};

describe('resolveRestore', () => {
  it('restores the identical bundle without a relation, zero included', () => {
    expect(resolveRestore(NO_RELATIONS, ref(A), { ...A })).toEqual({ kind: 'restore', relation: 'same', seconds: 120 });
    expect(resolveRestore(NO_RELATIONS, ref(A, 0), A)).toMatchObject({ seconds: 0 });
  });
  it.each(['bundleId', 'assetId', 'assetSha256', 'mapVersion', 'phraseSet', 'timelineId'] as const)('a different %s is a different bundle', (k) => {
    expect(reason(NO_RELATIONS, ref(A), { ...A, [k]: 'other' })).toBe('missing_compatibility_evidence');
  });
  it('a different duration is a different bundle', () => {
    expect(reason(NO_RELATIONS, ref(A), { ...A, qualifiedDurationSeconds: 601 })).toBe('missing_compatibility_evidence');
  });
  it.each([[-1], [601], [NaN], [Infinity], ['120'], [null]])('rejects the saved time %p', (s) => {
    expect(reason(NO_RELATIONS, ref(A, s), A)).toBe('invalid_saved_seconds');
  });
  it('an approved same-timeline relation carries the time unchanged', () => {
    expect(resolveRestore(registry([rel()]), ref(A), B)).toEqual({ kind: 'restore', relation: 'same_timeline', seconds: 120 });
  });
  it('rejects a time beyond the destination', () => expect(reason(registry([rel()]), ref(A, 550), B)).toBe('invalid_saved_seconds'));
  it('does not work in reverse', () => expect(reason(registry([rel()]), ref(B), A)).toBe('missing_compatibility_evidence'));
  it('does not extend to another destination', () => {
    expect(reason(registry([rel()]), ref(A), X)).toBe('missing_compatibility_evidence');
    expect(reason(registry([rel({ to: X })], [rel()]), ref(A), X)).toBe('relation_not_approved');
  });
  it('detects a change after approval', () => {
    const r = rel();
    const reg = registry([r]);
    r.evidenceId = 'changed';
    expect(reason(reg, ref(A), B)).toBe('relation_not_approved');
  });
  it('cannot verify without a digest function', () => {
    expect(reason({ ...registry([rel()]), digest: undefined }, ref(A), B)).toBe('relation_not_approved');
  });
  it('refuses two matching relations', () => {
    expect(reason(registry([rel(), rel({ evidenceId: 'other' })]), ref(A), B)).toBe('ambiguous_relations');
  });
  it('respects the approved streams', () => expect(reason(registry([rel()]), ref(A, 1, 'reading'), B)).toBe('out_of_scope'));
  it('does not cross phrase sets or timelines, even when approved', () => {
    const p2 = { ...B, phraseSet: 'P2' };
    const t2 = { ...B, timelineId: 'T2' };
    const a0 = { ...A, timelineId: null };
    const b0 = { ...B, timelineId: null };
    expect(reason(registry([rel({ to: p2 })]), ref(A), p2)).toBe('timeline_mismatch');
    expect(reason(registry([rel({ to: t2 })]), ref(A), t2)).toBe('timeline_mismatch');
    expect(reason(registry([rel({ from: a0, to: b0 })]), ref(a0), b0)).toBe('timeline_mismatch');
    expect(reason(registry([rel({ kind: 'phrase_mapping', to: p2 })]), ref(A), p2)).toBe('relation_kind_not_activated');
  });
  it('rejects malformed descriptors', () => {
    expect(reason(NO_RELATIONS, ref({ ...A, bundleId: '' }), A)).toBe('missing_or_malformed_descriptor');
    expect(resolveRestore(NO_RELATIONS, null as any, A).kind).toBe('reconciliation_required');
    for (const bad of [null, 'x', {}, { ...A, timelineId: '' }, { ...A, qualifiedDurationSeconds: 0 }, { ...A, qualifiedDurationSeconds: NaN }]) {
      expect(isValidDescriptor(bad)).toBe(false);
    }
  });
  it('approves nothing by default', () => {
    expect(NO_RELATIONS.relations).toEqual([]);
    expect(NO_RELATIONS.approvedDigests.size).toBe(0);
  });
});

describe('canonicalJson', () => {
  it('ignores key order and keeps array order', () => {
    expect(canonicalJson({ b: [2, 1], a: { d: null, c: 'x' } })).toBe('{"a":{"c":"x","d":null},"b":[2,1]}');
    expect(canonicalJson(undefined)).toBe('null');
  });
});
