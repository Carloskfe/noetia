"""Loads an E-1A contract module READ-ONLY from an exact commit (`git show`), never from a working tree or a merge."""
import importlib.util, os, subprocess, tempfile

REPO = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', '..', '..'))
R2_COMMIT = '38191ec6511ecc9e7fbb959b7b8bce4ccb0b89df'
R2_V4 = 'docs/reports/nem027-e1a-20261204/r2/harness/position_model_v4.py'
_cache = {}


def load(commit=R2_COMMIT, path=R2_V4):
    key = (commit, path)
    if key not in _cache:
        src = subprocess.run(['git', '-C', REPO, 'show', f'{commit}:{path}'], capture_output=True, check=True).stdout
        d = tempfile.mkdtemp(prefix='pinned-'); p = os.path.join(d, os.path.basename(path))
        open(p, 'wb').write(src)
        spec = importlib.util.spec_from_file_location(f'pinned_{commit[:7]}', p); m = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(m); _cache[key] = m
    return _cache[key]
