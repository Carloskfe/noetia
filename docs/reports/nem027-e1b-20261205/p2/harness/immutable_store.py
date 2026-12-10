#!/usr/bin/env python3
"""NEM-027 E-1B-P2: reference model of S3-style storage authority, for `immutable-asset/2` (../07-immutable-retrieval.md).

It answers one question: which IDENTITY can make a published bundle return other bytes? It encodes the documented S3
semantics of versioning and object lock. It does NOT show that any MinIO release implements them: that is the storage
qualification mission (../10-storage-qualification-mission.md). Nothing here contacts a server."""
import hashlib


class Denied(Exception):
    pass


ROOT = 'root'
# identity -> bucket -> allowed actions (the proposal). Root is not listed: it is never limited by policy.
POLICY = {
    'api': {'audio': {'get', 'put'}, 'bundles': {'get_version'}},
    'ingestion': {'audio': {'get', 'put'}},
    'publisher': {'audio': {'get'}, 'bundles': {'put', 'get_version'}},
    'auditor': {'bundles': {'get_version'}},
}


class Bucket:
    def __init__(self, versioned=False, lock=None):
        self.versioned, self.lock, self.objects, self.n = versioned, lock, {}, 0      # key -> [(version, bytes, retain_until)]


class Store:
    def __init__(self, policy=POLICY):
        self.b = {}; self.policy = policy; self.now = 0

    def _allow(self, who, bucket, action):
        if who != ROOT and action not in self.policy.get(who, {}).get(bucket, ()):
            raise Denied(f'{who}:{action}:{bucket}')

    def put(self, who, bucket, key, data, if_none_match=False):
        self._allow(who, bucket, 'put'); b = self.b[bucket]; cur = b.objects.setdefault(key, [])
        if if_none_match and cur:
            raise Denied('412')
        if not b.versioned:
            cur[:] = [v for v in cur if v[0] != 'null'] + [('null', data, None)]; return 'null'
        b.n += 1; v = f'v{b.n}'; cur.append((v, data, self.now + b.lock['seconds'] if b.lock else None)); return v

    def read(self, bucket, key, version=None):
        found = [v for v in self.b[bucket].objects.get(key, ()) if version is None or v[0] == version]
        if not found:
            raise KeyError('404')
        return found[-1][1]

    def get(self, who, bucket, key, version=None):
        self._allow(who, bucket, 'get_version' if version else 'get'); return self.read(bucket, key, version)

    def presign(self, who, bucket, key, version=None):
        """A bearer URL. The version is inside the signature, so the holder cannot change it. Ranges use the same URL."""
        self._allow(who, bucket, 'get_version' if version else 'get')
        return lambda lo=0, hi=None: self.read(bucket, key, version)[lo:hi]

    def delete_version(self, who, bucket, key, version, bypass=False):
        self._allow(who, bucket, 'delete_version'); b = self.b[bucket]
        for v in b.objects.get(key, []):
            if v[0] == version:
                if v[2] and v[2] > self.now and (b.lock['mode'] == 'COMPLIANCE' or not bypass):
                    raise Denied('locked')
                b.objects[key].remove(v); return
        raise KeyError('404')

    def suspend_versioning(self, who, bucket):
        self._allow(who, bucket, 'admin')
        if self.b[bucket].lock:
            raise Denied('a bucket with object lock keeps versioning')
        self.b[bucket].versioned = False


def publish(store, book, data, bucket='bundles'):
    """What the separate publisher does. Returns the immutable binding for the bundle row."""
    sha = hashlib.sha256(data).hexdigest(); key = f'{book}/sha256-{sha}.mp3'
    version = store.put('publisher', bucket, key, data, if_none_match=True)
    if version == 'null':
        raise ValueError('the bucket is not versioned: refuse to publish')
    if hashlib.sha256(store.get('publisher', bucket, key, version)).hexdigest() != sha:
        raise ValueError('stored bytes differ')
    return dict(assetBucket=bucket, assetKey=key, assetVersionId=version, assetSha256=sha)
