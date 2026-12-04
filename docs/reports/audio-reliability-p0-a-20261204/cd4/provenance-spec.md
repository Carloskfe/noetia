# C/D-4 §9: trusted provenance record specification (for future ingestion and recovery)

**Status:** specification only. **No existing asset has such a record.** No provenance is invented, and no existing transcript is claimed to have been generated from a particular recording unless evidence establishes it.

The machine-checkable consumer is `harness/cd4/d/identity_gate_v4.py`, which produces the PA-CD-21 scope.

## 1. When a record is written

A record is written only **at the moment of generation**, by the process that has both inputs in hand:
- **Ingestion:** audio object stored → transcript produced from exactly those bytes.
- **Recovery:** a qualified replacement asset is published → transcript re-bound or regenerated against it.

Retroactive records for existing pairs are **not** allowed. Existing pairs can at most reach `VERIFIED_SAMPLED_REGIONS`, through listening.

## 2. Record format (JSON)

```json
{
  "issuer": "<trusted pipeline identity, e.g. noetia-ingestion/1>",
  "asset_payload_sha256": "<SHA-256 of all MPEG audio frames of the served object, in order>",
  "entries": [
    {
      "segment_index": 0,
      "segment_payload_sha256": "<SHA-256 of the audio frames of this segment>",
      "transcript_source_sha256": "<SHA-256 of the exact transcript file bytes as stored>",
      "transcript_canonical_sha256": "<SHA-256 of the canonical cue form>",
      "parser_version": "nem027-vtt-parser/1"
    }
  ],
  "generated_at": "<ISO-8601>",
  "generator": {"tool": "<name>", "version": "<version>", "model": "<ASR/aligner model id + digest, if any>"},
  "evidence_origin": "<pipeline run id>"
}
```

**Integrity:** the record digest (`record_digest()`) is computed over `asset_payload_sha256` and the sorted entries. It is **pinned out of band** for the issuer in a trusted configuration that is not stored next to the record. An unpinned or self-asserted record is ignored as positive evidence.

## 3. Rules enforced by the gate

| Situation | Result |
|---|---|
| Trusted, pinned, complete, exact source digests equal for every segment | `VERIFIED_PROVENANCE` (whole-book recording identity; **timestamp accuracy still not established**) |
| Exact digest differs, canonical equal under the same parser version (reformatted file, sub-millisecond timestamp edits) | not verified, not contradicted (`canonical_only`) |
| Parser version differs | canonical form not compared; the exact digest decides |
| Exact and canonical both differ, or the segment / asset payload differs | `CONTRADICTED` |
| Missing, malformed, duplicated or untrusted | ignored |

## 4. Canonicalisation (parser `nem027-vtt-parser/1`)

These are the rules in `harness/cd4/d/transcript_identity.py` (`CANONICAL_RULES`). Any change creates a new `parser_version`. The canonical digest never stands in for the exact source digest.
