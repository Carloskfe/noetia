#!/usr/bin/env python3
"""NEM-027 E-1A-R2: reproduces PA-E1A-10 … PA-E1A-13 against the UNCHANGED R1 models
(../../r1/harness/seek_controller_v2.py, position_model_v3.py). Each check prints CONFIRMED when the R1 model shows
the defect. This file is evidence for the findings register, not a test of R2."""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'r1', 'harness'))
import position_model_v3 as pm3      # noqa: E402
import seek_controller_v2 as sc2     # noqa: E402

ENV = dict(engine='chromium', version=147, header_class='lame-gapless', sample_rate=22050)
out = []


def check(name, cond, detail):
    out.append(cond); print(f"{'CONFIRMED' if cond else 'NOT REPRODUCED'}  {name}: {detail}")


# PA-E1A-10: approved evidence hash lets an arbitrary function run
reg = sc2.ModelRegistry({'ev-1'})
reg.add(dict(id='rogue', kind='command', engine='chromium', version_range=(140, 150), header_class='lame-gapless', sample_rate=22050,
             contexts={'post-seek'}, rates={1.0}, evidence_sha256='ev-1', max_correction_s=0.2, fn=lambda x, c: x + 0.19))
y, lab = reg.apply('command', 10.0, ENV, 'post-seek', 1.0, 600)
check('PA-E1A-10', lab.startswith('qualified') and abs(y - 10.19) < 1e-9, f'unrelated function applied under approved evidence -> {y} {lab}')

# PA-E1A-11: one reviewed evidence hash authorizes an unrelated destination
clk = sc2.Clock(); c = sc2.SeekControllerV2(clk, sc2.ModelRegistry({'ev-k0'}), ENV)
c.load('a.mp3', dict(id='B1', timeline='T1', phrases=[])); sc2.run(clk, c.elements, c, 0.1)
c.load('z.mp3', dict(id='UNRELATED', timeline='T1', phrases=[]),
       restore=dict(relation='qualified_same_timeline', evidence_sha256='ev-k0', from_timeline='T1', canonical=120.0))
sc2.run(clk, c.elements, c, 0.5)
check('PA-E1A-11', c.confirmed is not None and abs(c.confirmed['canonical'] - 120.0) < 1e-9,
      f'restore into an unrelated bundle accepted on evidence alone -> state {c.state}')

# PA-E1A-12: fresh source never estimates/highlights/persists continuous playback without a seek
clk = sc2.Clock(); c = sc2.SeekControllerV2(clk, sc2.ModelRegistry(()), ENV)
c.load('a.mp3', dict(id='B1', timeline='T1', phrases=[])); sc2.run(clk, c.elements, c, 0.1); c.play(); sc2.run(clk, c.elements, c, 5.0)
check('PA-E1A-12', c.estimate is None and c.persisted == [] and c.el.currentTime > 4.0,
      f'engine at {c.el.currentTime:.2f}s, estimate={c.estimate}, persisted={len(c.persisted)}, state={c.state}')

# PA-E1A-13: replaced element keeps playing (two audible players) after recovery
clk = sc2.Clock(); c = sc2.SeekControllerV2(clk, sc2.ModelRegistry(()), ENV)
c.load('a.mp3', dict(id='B1', timeline='T1', phrases=[])); sc2.run(clk, c.elements, c, 0.1)
c.request(10.0); sc2.run(clk, c.elements, c, 0.4); c.play(); sc2.run(clk, c.elements, c, 0.5)
c.el.fail(); sc2.run(clk, c.elements, c, 0.5)
audible = [e for e in c.elements if not e.paused]
check('PA-E1A-13', len(audible) >= 2, f'{len(audible)} unpaused elements after recovery (old element never stopped or released)')

# DEP-1: R1 range is 2^53-1 and resolve compares an aggregated total revision
r = pm3.Record('u', 'b', 'P1', 10, {'B1': 9.0}); r.rev = {'reading': 2 ** 31 - 1, 'audio': 2 ** 31 - 1}
check('DEP-1', pm3.INT_MAX == 2 ** 53 - 1 and r.total_rev() > 2 ** 31 - 1, f'INT_MAX={pm3.INT_MAX}; total_rev()={r.total_rev()} exceeds int4')

# R2-F2: write idempotency is not payload-bound
r = pm3.Record('u', 'b', 'P1', 10, {'B1': 9.0}); r.claim('u', 'd', 'i', 0)
r.write('u', 'd', 'i', 1, 'reading', {'reading': dict(phraseIndex=1, phraseSet='P1')}, {'reading': 1}, 'op')
o = r.write('u', 'd', 'i', 1, 'reading', {'reading': dict(phraseIndex=9, phraseSet='P1')}, {'reading': 1}, 'op')
check('R2-F2', o == 'DUPLICATE', f'same opId with a different payload -> {o}')

print(f"{sum(out)}/{len(out)} R1 defects reproduced")
