"""Loads the shared contract model READ-ONLY from the exact commit published under PR #99. Nothing is merged."""
import importlib.util, os, subprocess, sys, tempfile

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = subprocess.run(['git', '-C', os.environ.get('NEM027_REPO', HERE), 'rev-parse', '--show-toplevel'], capture_output=True, text=True, check=True).stdout.strip()
R3_COMMIT = '03916a68e912d1680a718564273a1b785cb88b92'
R3_V5 = 'docs/reports/nem027-e1a-20261204/r3/harness/position_model_v5.py'


def load_file(path, name):
    spec = importlib.util.spec_from_file_location(name, path); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
    return m


def contract():
    src = subprocess.run(['git', '-C', REPO, 'show', f'{R3_COMMIT}:{R3_V5}'], capture_output=True, check=True).stdout
    with tempfile.TemporaryDirectory() as d:
        p = os.path.join(d, 'v5.py')
        with open(p, 'wb') as f:
            f.write(src)
        return load_file(p, 'contract_v5')


def p1_schema():
    """A private copy of the unchanged P1 schema model, so that extending it cannot affect P1's own tests."""
    return load_file(os.path.join(REPO, 'docs/reports/nem027-e1b-20261205/p1/harness/schema_model.py'), 'p1_schema')
