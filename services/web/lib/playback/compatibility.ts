/**
 * Restoring a saved position into a bundle (bundle-relation/1, E-1A-R2).
 *
 * MIRRORED FILE (see contracts.ts).
 *
 * A position carries over only between identical descriptors, or through one approved relation bound
 * to that exact directed pair. Everything else requires reconciliation, and the saved reference is
 * returned untouched. No approved relation exists, so today only identical bundles restore.
 */
import type { BundleDescriptor, SavedReference } from './contracts';

/** A reviewed claim that two bundles share one timeline. Approval covers the digest of the whole record. */
export interface BundleRelation {
  from: BundleDescriptor;
  to: BundleDescriptor;
  kind: 'same_timeline' | 'phrase_mapping';
  streams: readonly ('audio' | 'reading')[];
  evidenceId: string;
  evidenceSha256: string;
}

export interface RelationRegistry {
  relations: readonly BundleRelation[];
  /** PA-approved relation digests. Empty in production. */
  approvedDigests: ReadonlySet<string>;
  /** sha256 hex of a string. Without it no relation can be verified, so none is used. */
  digest?: (canonicalJson: string) => string;
}

export const NO_RELATIONS: RelationRegistry = { relations: [], approvedDigests: new Set() };

export type RestoreOutcome =
  | { kind: 'restore'; relation: 'same' | 'same_timeline'; seconds: number }
  | { kind: 'reconciliation_required'; reason: string; historicalReference: SavedReference };

const TEXT_FIELDS = ['bundleId', 'assetId', 'assetSha256', 'mapVersion', 'phraseSet'] as const;

export function isValidDescriptor(d: unknown): d is BundleDescriptor {
  if (d === null || typeof d !== 'object') return false;
  const x = d as BundleDescriptor;
  return (
    TEXT_FIELDS.every((k) => typeof x[k] === 'string' && x[k] !== '') &&
    (x.timelineId === null || (typeof x.timelineId === 'string' && x.timelineId !== '')) &&
    Number.isFinite(x.qualifiedDurationSeconds) &&
    x.qualifiedDurationSeconds > 0
  );
}

export function sameDescriptor(a: BundleDescriptor, b: BundleDescriptor): boolean {
  return (
    TEXT_FIELDS.every((k) => a[k] === b[k]) &&
    a.timelineId === b.timelineId &&
    a.qualifiedDurationSeconds === b.qualifiedDurationSeconds
  );
}

/** Key-sorted JSON, so a digest does not depend on property order. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

const within = (seconds: unknown, duration: number): seconds is number =>
  typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0 && seconds <= duration;

export function resolveRestore(
  registry: RelationRegistry,
  saved: SavedReference,
  current: BundleDescriptor,
): RestoreOutcome {
  const refuse = (reason: string): RestoreOutcome => ({
    kind: 'reconciliation_required',
    reason,
    historicalReference: saved,
  });
  if (!isValidDescriptor(saved?.descriptor) || !isValidDescriptor(current)) {
    return refuse('missing_or_malformed_descriptor');
  }
  const limit = current.qualifiedDurationSeconds;
  if (sameDescriptor(saved.descriptor, current)) {
    return within(saved.seconds, limit)
      ? { kind: 'restore', relation: 'same', seconds: saved.seconds }
      : refuse('invalid_saved_seconds');
  }

  const matches = registry.relations.filter(
    (r) => sameDescriptor(r.from, saved.descriptor) && sameDescriptor(r.to, current),
  );
  if (matches.length === 0) return refuse('missing_compatibility_evidence');
  if (matches.length > 1) return refuse('ambiguous_relations');
  const [relation] = matches;
  if (!registry.digest || !registry.approvedDigests.has(registry.digest(canonicalJson(relation)))) {
    return refuse('relation_not_approved');
  }
  if (!relation.streams.includes(saved.stream)) return refuse('out_of_scope');
  // Crossing phrase sets or timelines (K2/K3) is not activated.
  if (relation.kind !== 'same_timeline') return refuse('relation_kind_not_activated');
  if (
    saved.descriptor.timelineId === null ||
    saved.descriptor.timelineId !== current.timelineId ||
    saved.descriptor.phraseSet !== current.phraseSet
  ) {
    return refuse('timeline_mismatch');
  }
  return within(saved.seconds, limit)
    ? { kind: 'restore', relation: 'same_timeline', seconds: saved.seconds }
    : refuse('invalid_saved_seconds');
}
