#!/usr/bin/env python3
"""NEM-027 E-1A-R2: exact model-qualification binding (PA-E1A-10). Successor of ModelRegistry in
../../r1/harness/seek_controller_v2.py, which stays unchanged as a historical file.

STRUCTURAL reference model. No compensation model is approved or activated: `QualificationRegistry` starts
with an EMPTY approved set, and only tests add test-only identities.

Problem (PA-E1A-10). In R1, a model applied whenever its `evidence_sha256` was in the reviewed set. The evidence
was not bound to the code or parameters that actually ran, so any function could ride on approved evidence.

Contract `qualification-binding/1`
  A QualificationIdentity is an immutable record over the fields listed in IDENTITY_FIELDS:
    implementation id and version; source digest; parameters and their digest; engine and version range;
    asset/header class; sample rate; playback contexts; playback rates; correction bound;
    evidence id and digest; reviewed applicability scope.
  identity_digest = sha256(canonical JSON of all fields). PA review approves an identity_digest, never an
  evidence hash alone.

  Invocation boundary (QualificationRegistry.apply). For every call:
    1. Recompute sha256(source) and sha256(canonical params) from the bytes about to execute. Both must
       equal the identity's digests, so a changed implementation after qualification is detected at call time.
    2. Recompute identity_digest. It must be in the approved set.
    3. The invocation's engine, version, header class, sample rate, context, rate and scope key must all be
       inside the identity.
    4. Compile the function FROM THE SAME VERIFIED SOURCE BYTES (verify-then-compile; no separately supplied
       callable), call it with the verified params, then validate the output: a real finite number,
       0 <= y <= duration, |y - x| <= the identity's correction bound.
  Any failure:
    - command mapping -> IDENTITY command (y = x), label 'unqualified[:reason]';
    - observation mapping -> the raw engine value, labelled as an unqualified estimate.
"""
import hashlib, json, math

IDENTITY_FIELDS = ('kind', 'impl_id', 'impl_version', 'source_sha256', 'params', 'params_sha256', 'engine',
                   'version_range', 'header_class', 'sample_rate', 'contexts', 'rates', 'max_correction_s',
                   'evidence_id', 'evidence_sha256', 'scope')
KINDS = ('command', 'observation')


def sha(b):
    return hashlib.sha256(b if isinstance(b, bytes) else b.encode('utf-8')).hexdigest()


def canonical(obj):
    """Deterministic JSON: sorted keys, no whitespace variance; sets/tuples normalised to sorted lists."""
    def norm(x):
        if isinstance(x, dict):
            return {str(k): norm(v) for k, v in x.items()}
        if isinstance(x, (set, frozenset)):
            return sorted(norm(v) for v in x)
        if isinstance(x, (list, tuple)):
            return [norm(v) for v in x]
        if isinstance(x, float) and not math.isfinite(x):
            raise ValueError('non-finite number in canonical form')
        return x
    return json.dumps(norm(obj), sort_keys=True, separators=(',', ':'), allow_nan=False)


def make_identity(kind, impl_id, impl_version, source, params, engine, version_range, header_class, sample_rate,
                  contexts, rates, max_correction_s, evidence_id, evidence_sha256, scope):
    """Build the identity from the actual source text and params (the qualification step does this once)."""
    ident = dict(kind=kind, impl_id=impl_id, impl_version=impl_version, source_sha256=sha(source),
                 params=params, params_sha256=sha(canonical(params)), engine=engine,
                 version_range=list(version_range), header_class=header_class, sample_rate=sample_rate,
                 contexts=sorted(contexts), rates=sorted(rates), max_correction_s=max_correction_s,
                 evidence_id=evidence_id, evidence_sha256=evidence_sha256, scope=scope)
    return ident


def identity_digest(ident):
    if not isinstance(ident, dict) or set(ident) != set(IDENTITY_FIELDS):
        raise ValueError('identity fields')
    return sha(canonical({k: ident[k] for k in IDENTITY_FIELDS}))


class Implementation:
    """An executable mapping artifact: source text defining `def mapping(x, ctx, params)`, plus parameters.
    The registry never accepts a bare callable."""

    def __init__(self, impl_id, impl_version, source, params):
        self.impl_id, self.impl_version, self.source, self.params = impl_id, impl_version, source, params


def _compile(source):
    ns = {'math': math}
    exec(compile(source, '<qualified-mapping>', 'exec'), {'__builtins__': {}, 'math': math}, ns)
    fn = ns.get('mapping')
    if not callable(fn):
        raise ValueError('no mapping()')
    return fn


def _real(y):
    return type(y) in (int, float) and math.isfinite(y)


class QualificationRegistry:
    def __init__(self, approved_identity_digests=()):
        self.approved = frozenset(approved_identity_digests)   # PA-approved identity digests; EMPTY in production
        self.bindings = []                                     # (identity, Implementation)
        self.calls = []                                        # audit: (kind, label)

    def bind(self, identity, implementation):
        self.bindings.append((identity, implementation))

    def _check(self, ident, impl, kind, env, context, rate, scope_key):
        if ident.get('kind') != kind:
            return 'kind'
        if (impl.impl_id, impl.impl_version) != (ident['impl_id'], ident['impl_version']):
            return 'impl_identity'
        if sha(impl.source) != ident['source_sha256']:
            return 'source_digest'
        try:
            if sha(canonical(impl.params)) != ident['params_sha256'] or canonical(impl.params) != canonical(ident['params']):
                return 'params_digest'
            d = identity_digest(ident)
        except (ValueError, TypeError):
            return 'identity_malformed'
        if d not in self.approved:
            return 'identity_not_approved'
        if (env.get('engine'), env.get('header_class'), env.get('sample_rate')) != (ident['engine'], ident['header_class'], ident['sample_rate']):
            return 'engine_or_asset_context'
        lo, hi = ident['version_range']
        if not (type(env.get('version')) is int and lo <= env['version'] <= hi):
            return 'engine_version'
        if context not in ident['contexts']:
            return 'playback_context'
        if rate not in ident['rates']:
            return 'playback_rate'
        sc = ident['scope']
        if not (isinstance(sc, dict) and scope_key in sc.get('bundles', ())):
            return 'applicability_scope'
        return None

    def apply(self, kind, x, env, context, rate, duration, scope_key):
        """Returns (value, label). Never raises for a bad model; falls back to identity / unqualified estimate."""
        if kind not in KINDS or not _real(x):
            raise ValueError('bad invocation')
        reasons = []
        for ident, impl in self.bindings:
            why = self._check(ident, impl, kind, env, context, rate, scope_key)
            if why:
                reasons.append(why); continue
            src = impl.source                                  # the bytes that were just hashed
            if sha(src) != ident['source_sha256']:             # re-check immediately before compiling (TOCTOU)
                reasons.append('source_digest'); continue
            try:
                y = _compile(src)(x, context, json.loads(canonical(impl.params)))
            except Exception:                                  # noqa: BLE001 (a failing model is just unqualified)
                reasons.append('execution_error'); continue
            if not (_real(y) and 0 <= y <= duration and abs(y - x) <= ident['max_correction_s']):
                label = 'unqualified(rejected_output)'
                self.calls.append((kind, label))
                return x, label
            label = 'qualified:' + identity_digest(ident)[:12]
            self.calls.append((kind, label))
            return y, label
        label = 'unqualified' if not reasons else 'unqualified:' + sorted(set(reasons))[0]
        self.calls.append((kind, label))
        return x, label
