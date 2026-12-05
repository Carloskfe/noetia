#!/usr/bin/env python3
"""NEM-027 C/D-2 §6.1 — corrected A1 offline qualification (C/D-1 results preserved separately).

Uses the strict bounded parser (mpeg_stream), failure-aware PCM comparison (pcm_compare), the corrected
Q-1 counting conventions (cd2/q1-q5-spec.md) and records the Q-5 effects measurable with ffmpeg.
Candidates go to <cd-root>/candidates/A1-cd2/ (C/D-1 candidates untouched).
usage: qualify_a1_v2.py <cd-root> <harness-dir> <out.json> <fixture-relpath>...
"""
import hashlib, importlib.util, json, os, subprocess, sys

root, H, out = sys.argv[1:4]
fixtures = sys.argv[4:]


def load(n, p):
    s = importlib.util.spec_from_file_location(n, p); m = importlib.util.module_from_spec(s); s.loader.exec_module(m); return m


ms = load('ms', os.path.join(H, 'cd2', 'mpeg_stream.py'))
pc = load('pc', os.path.join(H, 'cd2', 'pcm_compare.py'))
CAND = os.path.join(root, 'candidates', 'A1-cd2')
WORK = os.path.join(root, 'work', 'fixtures-c')
CHAPTERS = {}
for line in open(os.path.join(WORK, 'chapters.txt')):
    k, v = line.strip().split(':'); CHAPTERS[k] = v.split(',')
A1 = ['ffmpeg', '-nostdin', '-hide_banner', '-loglevel', 'error', '-y', '-i', 'IN', '-map', '0:a:0', '-c:a', 'copy',
      '-map_metadata', '-1', '-id3v2_version', '0', '-write_xing', '1', 'OUT']


def fsha(p):
    h = hashlib.sha256()
    with open(p, 'rb') as fh:
        for c in iter(lambda: fh.read(1 << 20), b''):
            h.update(c)
    return h.hexdigest()


def run_a1(src, dst):
    cmd = [src if x == 'IN' else dst if x == 'OUT' else x for x in A1]
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0 and os.path.exists(dst):
        os.remove(dst)                      # fail closed: no partial candidate survives
    return r.returncode, r.stderr.strip()[:300]


def header_type(info):
    if not info:
        return None
    enc = (info.get('encoder') or '')
    if enc.startswith(('Lavf', 'Lavc')):
        return 'FFmpeg-Xing/Info'
    if enc.startswith('LAME') or enc.startswith('L3.9'):
        return 'LAME-Info'
    return info.get('tag') + '(no LAME ext)'


def precheck(d):
    reasons = list({e['code'] for e in d['errors']})
    if len(d['params']) > 1:
        reasons.append('mixed_mpeg_parameters')
    if any((s['main_data_begin'] or 0) > 0 for s in d['segments'] if s['audio_frames']):
        reasons.append('reservoir_dependency_at_segment_start')
    if d['totals']['audio'] == 0:
        reasons.append('no_valid_layer3_frames')
    return sorted(set(reasons))


def leading_id3(path):
    with open(path, 'rb') as fh:
        h = fh.read(10)
    return 10 + ((h[6] << 21) | (h[7] << 14) | (h[8] << 7) | h[9]) if h[:3] == b'ID3' else 0


def ffprobe_duration(path):
    r = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path], capture_output=True, text=True)
    try:
        return float(r.stdout.strip())
    except ValueError:
        return None


def decoded_samples(path, manual_skip):
    cmd = ['ffmpeg', '-nostdin', '-loglevel', 'quiet'] + (['-flags2', '+skip_manual'] if manual_skip else []) + ['-i', path, '-f', 's16le', '-']
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE)
    n = 0
    for c in iter(lambda: p.stdout.read(1 << 16), b''):
        n += len(c)
    p.stdout.close()
    return n, p.wait()


def q1_check(src, cand, cand_path):
    lead = cand['segments'][0]['info'] or {}
    typ = header_type(lead)
    seg0 = cand['segments'][0]
    spf, sr = seg0['spf'] or src['segments'][0]['spf'], seg0['sr'] or src['segments'][0]['sr']
    nphys, naud, ninfo = cand['totals']['physical'], cand['totals']['audio'], cand['totals']['info']
    inner_info = ninfo - (1 if seg0['info'] else 0)
    xf, xb = lead.get('frames'), lead.get('bytes')
    lid3 = leading_id3(cand_path)
    expected_xf = {'FFmpeg-Xing/Info': nphys - 1, 'LAME-Info': naud}.get(typ)
    toc = seg0['toc'] or []
    checks = dict(
        header_type_supported=expected_xf is not None,
        xframes_convention=expected_xf is not None and xf == expected_xf,
        xbytes_equals_bytes_after_leading_id3=xb == cand['bytes'] - lid3,
        toc_bounds_monotone=bool(toc) and len(toc) == 100 and toc[0] == 0 and all(a <= b for a, b in zip(toc, toc[1:])),
        audio_payload_frames_preserved=naud == src['totals']['audio'],
        header_vs_audio_duration_explained=xf is not None and (xf - naud) == (inner_info if typ == 'FFmpeg-Xing/Info' else 0))
    dur = dict(spf=spf, sr=sr, Nphys=nphys, Naudio=naud, leading_metadata_frames=1 if seg0['info'] else 0, internal_metadata_frames=inner_info,
               Xframes=xf, Xbytes=xb, header_type=typ, Dheader_s=round(xf * spf / sr, 6) if xf else None,
               Dframes_audio_s=round(naud * spf / sr, 6), Dheader_minus_Dframes_s=round((xf - naud) * spf / sr, 6) if xf else None,
               ffprobe_duration_s=ffprobe_duration(cand_path), delay=lead.get('delay'), padding=lead.get('padding'))
    return ('PASS' if all(checks.values()) else 'FAIL'), checks, dur


def q5_effects(src_path, cand_path, src, cand, name):
    """Measured with ffmpeg only (browser effects are measured in the engine run)."""
    s_on, rc1 = decoded_samples(src_path, False); s_off, rc2 = decoded_samples(src_path, True)
    c_on, rc3 = decoded_samples(cand_path, False); c_off, rc4 = decoded_samples(cand_path, True)
    ch = 2 if any('stereo' in p for p in src['params']) else 1
    eff = dict(decoder='ffmpeg 8.0.1', rcs=[rc1, rc2, rc3, rc4],
               src_samples_gapless_on=s_on // (2 * ch), src_samples_gapless_off=s_off // (2 * ch),
               cand_samples_gapless_on=c_on // (2 * ch), cand_samples_gapless_off=c_off // (2 * ch),
               frame_samples=src['totals']['audio'] * (src['segments'][0]['spf'] or 0),
               src_meta=dict(first_delay=(src['segments'][0]['info'] or {}).get('delay'),
                             last_padding=next(((s['info'] or {}).get('padding') for s in reversed(src['segments']) if s['info']), None)),
               cand_meta=dict(delay=(cand['segments'][0]['info'] or {}).get('delay'), padding=(cand['segments'][0]['info'] or {}).get('padding')))
    # reconstruction of the original, independently encoded chapter timelines (synthetic fixtures only)
    if name in CHAPTERS:
        paths = [os.path.join(WORK, f + '.mp3') for f in CHAPTERS[name]]
        if all(os.path.exists(x) for x in paths):
            indep, starts_indep, acc = [], [], 0
            for x in paths:
                n, _ = decoded_samples(x, False)
                starts_indep.append(acc); acc += n // (2 * ch); indep.append(n // (2 * ch))
            seg_samples = [s['samples'] for s in src['segments'] if s['audio_frames']]
            starts_served, acc2 = [], 0
            first_trim = (eff['src_samples_gapless_off'] - eff['src_samples_gapless_on'])
            for i, sm in enumerate(seg_samples):
                starts_served.append(max(0, acc2 - first_trim)); acc2 += sm
            eff['independent_chapter_timeline'] = dict(
                chapter_decoded_samples=indep, chapter_starts_independent=starts_indep, chapter_starts_source_as_served=starts_served,
                boundary_offsets_samples=[b - a for a, b in zip(starts_indep, starts_served)],
                total_independent=sum(indep), total_source_as_served=eff['src_samples_gapless_on'])
    return eff


rows = []
for rel in fixtures:
    src_path = os.path.join(root, rel)
    name = os.path.splitext(os.path.basename(src_path))[0]
    src_sha0 = fsha(src_path)
    src = ms.parse(src_path)
    rej = precheck(src)
    row = dict(fixture=rel, source=dict(bytes=src['bytes'], sha256=src['sha256'], params=src['params'], totals=src['totals'], errors=src['errors']))
    if rej:
        row.update(precheck='REJECTED', reasons=rej, a1='NOT APPLIED (expected rejection of an invalid input)')
        row['input_unchanged'] = fsha(src_path) == src_sha0
        rows.append(row); print(name, 'REJECTED', rej); continue
    os.makedirs(CAND, exist_ok=True)
    c1, c2 = os.path.join(CAND, name + '.a1.mp3'), os.path.join(CAND, name + '.a1.run2.mp3')
    rc1, e1 = run_a1(src_path, c1); rc2, e2 = run_a1(src_path, c2)
    if rc1 or rc2:
        row.update(precheck='ACCEPTED', a1=f'A1 FAILED rc={rc1},{rc2}: {e1 or e2}'); rows.append(row); print(name, 'A1 FAILED'); continue
    sha1, sha2 = fsha(c1), fsha(c2); os.remove(c2)
    cand = ms.parse(c1)
    ch = 2 if any('stereo' in p for p in src['params']) else 1
    sr = src['segments'][0]['sr']
    inner_src = 2 * max(0, sum(1 for s in src['segments'] if s['audio_frames']) - 1)
    inner_cand = 2 * max(0, sum(1 for s in cand['segments'] if s['audio_frames']) - 1)
    q1, q1c, q1d = q1_check(src, cand, c1)
    q3 = pc.compare(src_path, c1, sr, ch, inner_src, inner_cand)
    q2 = cand['payload_sha256'] == src['payload_sha256'] and \
        [s['payload_sha256'] for s in cand['segments'] if s['audio_frames']] == [s['payload_sha256'] for s in src['segments'] if s['audio_frames']]
    q6 = q2 and all((s['main_data_begin'] or 0) == 0 for s in cand['segments'] if s['audio_frames'])
    q9 = [s['audio_frames'] for s in cand['segments'] if s['audio_frames']] == [s['audio_frames'] for s in src['segments'] if s['audio_frames']]
    p1 = json.loads(subprocess.run(['node', os.path.join(H, 'cd2', 'p1_leading.js'), c1], capture_output=True, text=True, check=True).stdout)
    row.update(precheck='ACCEPTED', candidate=dict(bytes=cand['bytes'], sha256=sha1, errors=cand['errors']),
               Q1=dict(state=q1, checks=q1c, values=q1d),
               Q2=dict(state='PASS' if q2 else 'FAIL'),
               Q3=q3,
               Q5=dict(state='MEASURED (disposition by PA)', ffmpeg=q5_effects(src_path, c1, src, cand, name)),
               Q6=dict(state='PASS' if q6 else 'FAIL', scope='no frame removed + segment starts main_data_begin = 0; does NOT prove invisible splices safe'),
               Q8=dict(state='INFO', cand_info_frames=cand['totals']['info'], cand_id3v2_bytes=cand['totals']['id3v2'], cand_id3v1_bytes=cand['totals']['id3v1']),
               Q9=dict(state='PASS' if q9 else 'FAIL'),
               Q14_determinism=dict(state='PASS' if sha1 == sha2 else 'FAIL', sha_run1=sha1, sha_run2=sha2),
               P1=dict(state='PASS' if p1['classification'] == 'consistent' else 'FAIL', bytesRead=p1['bytesRead']),
               input_unchanged=fsha(src_path) == src_sha0)
    rows.append(row)
    print(name, {k: (row[k]['state'] if isinstance(row[k], dict) else row[k]) for k in ('Q1', 'Q2', 'Q3', 'Q6', 'Q9', 'Q14_determinism', 'P1')})
json.dump(rows, open(out, 'w'), indent=1)
