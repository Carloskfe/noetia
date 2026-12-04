#!/usr/bin/env python3
"""NEM-027 C/D-1 steps 5-6 — A1 (FFmpeg stream copy) offline qualification.

For every input: harness pre-check (fail closed) -> A1 twice -> Q-1, Q-2, Q-3 (ffmpeg PCM), Q-5,
Q-6, Q-8, Q-9, Q-14 and the P-1 classification of the candidate. Inputs are never written.
usage: qualify_a1.py <cd-root> <harness-dir> <out.json> <fixture-relpath>...
"""
import hashlib, json, os, subprocess, sys, importlib.util

root, H, out = sys.argv[1:4]
fixtures = sys.argv[4:]
spec = importlib.util.spec_from_file_location('m', os.path.join(H, 'cd/c/mpeg_frames.py'))
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
A1 = ['ffmpeg', '-nostdin', '-hide_banner', '-loglevel', 'error', '-y', '-i', None, '-map', '0:a:0', '-c:a', 'copy',
      '-map_metadata', '-1', '-id3v2_version', '0', '-write_xing', '1', None]
CAND = os.path.join(root, 'candidates', 'A1')


def a1(src, dst):
    cmd = list(A1); cmd[7] = src; cmd[-1] = dst
    subprocess.run(cmd, check=True)
    return cmd


def pcm(path):
    """ffmpeg decode to s16le native channels; per-second sha256 digests + total samples (frames)."""
    info = json.loads(subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'a:0', '-show_entries',
                                      'stream=sample_rate,channels', '-of', 'json', path], capture_output=True, text=True, check=True).stdout)['streams'][0]
    sr, ch = int(info['sample_rate']), int(info['channels'])
    p = subprocess.Popen(['ffmpeg', '-nostdin', '-loglevel', 'error', '-i', path, '-f', 's16le', '-'], stdout=subprocess.PIPE)
    per = sr * ch * 2
    digests, total, buf = [], hashlib.sha256(), b''
    nbytes = 0
    while True:
        c = p.stdout.read(1 << 16)
        if not c:
            break
        nbytes += len(c); total.update(c); buf += c
        while len(buf) >= per:
            digests.append(hashlib.sha256(buf[:per]).hexdigest()[:16]); buf = buf[per:]
    if buf:
        digests.append(hashlib.sha256(buf).hexdigest()[:16])
    p.wait()
    return dict(sr=sr, channels=ch, samples=nbytes // (2 * ch), sha256=total.hexdigest(), per_second=digests, rc=p.returncode)


def precheck(info):
    reasons = []
    t = info['totals']
    if t['audio'] == 0:
        reasons.append('no_valid_layer3_frames')
    if len(info['params']) > 1:
        reasons.append('mixed_mpeg_parameters')
    if t['junk'] > 0:
        reasons.append('junk_bytes')
    if t['truncated'] > 0:
        reasons.append('truncated_tail')
    if any((s['main_data_begin'] or 0) > 0 for s in info['segments'] if s['audio_frames']):
        reasons.append('reservoir_dependency_at_segment_start')
    return reasons


def p1_class(path):
    js = ("process.env.NEM027_A1_LIBRARY_MODE='1';const p1=require(process.argv[1]);const fs=require('fs');"
          "const b=fs.readFileSync(process.argv[2]);const a=p1.analyzeLeadingBytes(b.subarray(0,Math.min(b.length,65536)),0,b.length);"
          "console.log(p1.classify(a,b.length,null).classification)")
    return subprocess.run(['node', '-e', js, os.path.join(H, 'prod-readonly-audio-header-check.js'), path],
                          capture_output=True, text=True, check=True).stdout.strip()


def state(ok):
    return 'PASS' if ok else 'FAIL'


rows = []
for rel in fixtures:
    src = os.path.join(root, rel)
    name = os.path.splitext(os.path.basename(src))[0]
    info = m.parse(src)
    rej = precheck(info)
    row = dict(fixture=rel, source=dict(bytes=info['bytes'], sha256=info['sha256'], params=info['params'], totals=info['totals'],
                                         segments=[dict(start=s['start'], audio_frames=s['audio_frames'], seconds=s['seconds'],
                                                        mdb=s['main_data_begin'], info=s['info']) for s in info['segments']]))
    if rej:
        row.update(precheck='REJECTED', reasons=rej, a1='NOT APPLIED (rejected by pre-check: expected for invalid fixtures)')
        rows.append(row); print(name, 'REJECTED', rej); continue
    os.makedirs(CAND, exist_ok=True)
    c1, c2 = os.path.join(CAND, name + '.a1.mp3'), os.path.join(CAND, name + '.a1.run2.mp3')
    cmd = a1(src, c1); a1(src, c2)
    cand = m.parse(c1); cand2_sha = hashlib.sha256(open(c2, 'rb').read()).hexdigest(); os.remove(c2)
    lead = cand['segments'][0]['info'] or {}
    spf, sr = cand['segments'][0]['spf'] or info['segments'][0]['spf'], cand['segments'][0]['sr'] or info['segments'][0]['sr']
    n_src, n_c = info['totals']['audio'], cand['totals']['audio']
    lead_id3 = 0
    with open(c1, 'rb') as fh:
        hd = fh.read(10)
        if hd[:3] == b'ID3':
            lead_id3 = 10 + ((hd[6] << 21) | (hd[7] << 14) | (hd[8] << 7) | hd[9])
    # Q-1 (corrected semantics)
    xf, xb = lead.get('frames'), lead.get('bytes')
    q1 = dict(Nphys_src=info['totals']['physical'], Naudio_src=n_src, Nphys_cand=cand['totals']['physical'], Naudio_cand=n_c,
              Xframes=xf, Xbytes=xb, cand_bytes=cand['bytes'], cand_leading_id3=lead_id3, spf=spf, sr=sr,
              Dhdr=round(xf * spf / sr, 6) if xf else None, Daudio=round(n_c * spf / sr, 6),
              toc_present=lead.get('toc') is not None if cand['segments'][0]['info'] else False)
    toc = cand['segments'][0]['toc'] or []
    q1['toc_monotone_bounded'] = bool(toc) and toc[0] == 0 and all(0 <= x <= 255 for x in toc) and all(a <= b for a, b in zip(toc, toc[1:]))
    q1_checks = dict(naudio_equal=n_src == n_c, xframes_vs_naudio=xf is not None and abs(xf - n_c) <= 1,
                     xbytes_vs_file=xb is not None and abs(xb - (cand['bytes'] - lead_id3)) <= 1441,
                     dhdr_vs_daudio=xf is not None and abs(xf - n_c) * spf / sr <= spf / sr + 1e-9,
                     toc=q1['toc_monotone_bounded'])
    # Q-3 / Q-4 (ffmpeg) PCM
    ps, pc = pcm(src), pcm(c1)
    q3_equal = ps['sha256'] == pc['sha256']
    first_diff = next((i for i, (a, b) in enumerate(zip(ps['per_second'], pc['per_second'])) if a != b), None)
    # Q-5 encoder delay / padding
    src_first = next((s['info'] for s in info['segments'] if s['info']), {}) or {}
    src_last = next((s['info'] for s in reversed(info['segments']) if s['info']), {}) or {}
    q5 = dict(src_first_delay=src_first.get('delay'), src_last_padding=src_last.get('padding'),
              cand_delay=lead.get('delay'), cand_padding=lead.get('padding'), cand_encoder=lead.get('encoder'),
              ffmpeg_samples_src=ps['samples'], ffmpeg_samples_cand=pc['samples'], frame_samples=n_c * spf)
    q5_ok = q5['cand_delay'] == q5['src_first_delay'] and q5['cand_padding'] == q5['src_last_padding']
    # Q-6 reservoir: no audio frame removed (Q-2) and every segment start main_data_begin == 0
    q6_ok = all((s['main_data_begin'] or 0) == 0 for s in cand['segments'] if s['audio_frames'])
    # Q-2 payload
    q2_ok = cand['payload_sha256'] == info['payload_sha256'] and \
        [s['payload_sha256'] for s in cand['segments'] if s['audio_frames']] == [s['payload_sha256'] for s in info['segments'] if s['audio_frames']]
    # Q-8 inner blocks
    q8 = dict(cand_info_frames=cand['totals']['info'], cand_id3v2_bytes=cand['totals']['id3v2'], cand_id3v1_bytes=cand['totals']['id3v1'],
              src_info_frames=info['totals']['info'])
    # Q-9 boundaries: candidate segment frame counts equal source's
    q9_ok = [s['audio_frames'] for s in cand['segments'] if s['audio_frames']] == [s['audio_frames'] for s in info['segments'] if s['audio_frames']]
    p1c = p1_class(c1)
    row.update(precheck='ACCEPTED', a1_command=' '.join(x if x not in (src, c1) else ('IN' if x == src else 'OUT') for x in cmd),
               candidate=dict(bytes=cand['bytes'], sha256=cand['sha256'], params=cand['params']),
               Q1=dict(state=state(all(q1_checks.values())), checks=q1_checks, values=q1),
               Q2=dict(state=state(q2_ok)),
               Q3=dict(state=state(q3_equal), first_differing_second=first_diff, samples_src=ps['samples'], samples_cand=pc['samples']),
               Q4_ffmpeg=dict(state=state(q3_equal), note='identical decoded PCM => zero offset at every boundary under ffmpeg'),
               Q5=dict(state=state(q5_ok), values=q5),
               Q6=dict(state=state(q6_ok and q2_ok)),
               Q8=dict(state='INFO', values=q8),
               Q9=dict(state=state(q9_ok), cand_segments=[(s['start'], s['audio_frames'], s['seconds']) for s in cand['segments']]),
               Q14_determinism=dict(state=state(cand2_sha == cand['sha256'])),
               P1_candidate=dict(state=state(p1c == 'consistent'), classification=p1c))
    rows.append(row)
    print(name, {k: row[k]['state'] for k in ('Q1', 'Q2', 'Q3', 'Q5', 'Q6', 'Q9', 'Q14_determinism', 'P1_candidate')})
json.dump(rows, open(out, 'w'), indent=1)
