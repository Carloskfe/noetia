#!/usr/bin/env python3
"""NEM-027 C/D-3 — A1 vs A2 offline qualification on identical inputs (Q-1…Q-9, Q-14, Q-5 effects).
Candidates go to <cd-root>/candidates/{A1-cd3,A2-cd3}/. Same parser, PCM comparison and conventions for both.
A2 variants: full (primary, padding as served) for every valid input; for Filipenses and J also id3only
(ID3 stripped, inner Info kept), infoonly (inner Info stripped, ID3 kept) and padded (last chapter's padding).
usage: qualify_cd3.py <cd-root> <harness-dir> <out.json> <input-relpath>...
"""
import hashlib, importlib.util, json, os, subprocess, sys

root, H, out = sys.argv[1:4]
inputs = sys.argv[4:]


def load(n, p):
    s = importlib.util.spec_from_file_location(n, p); m = importlib.util.module_from_spec(s); s.loader.exec_module(m); return m


ms = load('ms', os.path.join(H, 'cd2', 'mpeg_stream.py'))
pc = load('pc', os.path.join(H, 'cd2', 'pcm_compare.py'))
a2 = load('a2', os.path.join(H, 'cd3', 'a2_repack.py'))
A1 = ['ffmpeg', '-nostdin', '-hide_banner', '-loglevel', 'error', '-y', '-i', 'IN', '-map', '0:a:0', '-c:a', 'copy',
      '-map_metadata', '-1', '-id3v2_version', '0', '-write_xing', '1', 'OUT']
VARIANTS_FOR = {'filipenses-localdev', 'J-mpeg1-44k-stereo-concat'}


def fsha(p):
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        for c in iter(lambda: f.read(1 << 20), b''):
            h.update(c)
    return h.hexdigest()


def samples(path, manual):
    cmd = ['ffmpeg', '-nostdin', '-loglevel', 'quiet'] + (['-flags2', '+skip_manual'] if manual else []) + ['-i', path, '-f', 's16le', '-']
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE); n = 0
    for c in iter(lambda: p.stdout.read(1 << 16), b''):
        n += len(c)
    p.stdout.close(); return n, p.wait()


def header_type(info):
    enc = (info or {}).get('encoder') or ''
    return 'FFmpeg-Xing/Info' if enc.startswith(('Lavf', 'Lavc')) else 'LAME-Info' if enc.startswith(('LAME', 'L3.9')) else None


def q1(src, cand, path):
    seg0 = cand['segments'][0]; lead = seg0['info'] or {}; typ = header_type(lead)
    nphys, naud, ninfo = cand['totals']['physical'], cand['totals']['audio'], cand['totals']['info']
    inner = ninfo - (1 if seg0['info'] else 0)
    xf, xb = lead.get('frames'), lead.get('bytes')
    exp_xf = {'FFmpeg-Xing/Info': nphys - 1, 'LAME-Info': naud}.get(typ)
    with open(path, 'rb') as f:
        hd = f.read(10)
    lid3 = 10 + ((hd[6] << 21) | (hd[7] << 14) | (hd[8] << 7) | hd[9]) if hd[:3] == b'ID3' else 0
    toc = seg0['toc'] or []
    chk = dict(header_type_supported=exp_xf is not None, xframes_convention=xf == exp_xf, xbytes=xb == cand['bytes'] - lid3,
               toc=len(toc) == 100 and toc[0] == 0 and all(a <= b for a, b in zip(toc, toc[1:])),
               audio_frames_preserved=naud == src['totals']['audio'],
               header_vs_audio_explained=xf is not None and (xf - naud) == (inner if typ == 'FFmpeg-Xing/Info' else 0))
    spf, sr = seg0['spf'] or src['segments'][0]['spf'], seg0['sr'] or src['segments'][0]['sr']
    return ('PASS' if all(chk.values()) else 'FAIL'), chk, dict(header_type=typ, Nphys=nphys, Naudio=naud, inner_metadata_frames=inner, Xframes=xf, Xbytes=xb,
                                                                Dheader_minus_Dframes_s=round((xf - naud) * spf / sr, 6) if xf else None, delay=lead.get('delay'), padding=lead.get('padding'))


def evaluate(src_path, src, cand_path, method, variant, det_sha2):
    cand = ms.parse(cand_path)
    ch = 2 if any('stereo' in p for p in src['params']) else 1
    sr = src['segments'][0]['sr']
    inner_src = 2 * max(0, sum(1 for s in src['segments'] if s['audio_frames']) - 1)
    inner_cand = 2 * max(0, sum(1 for s in cand['segments'] if s['audio_frames']) - 1) + 2 * cand['totals']['info']
    st1, c1, v1 = q1(src, cand, cand_path)
    q3 = pc.compare(src_path, cand_path, sr, ch, inner_src, inner_cand)
    if q3['state'] == 'FAIL' and q3['reason'] in ('sample_count_differs', 'pcm_differs') and variant == 'padded':
        diff = q3['source']['samples'] - q3['candidate']['samples']
        q3['state'] = 'EXPLAINED_DIFFERENCE' if 0 < diff <= 4096 else 'FAIL'
        q3['note'] = f'candidate declares end padding; ffmpeg trims {diff} final samples (source-as-served keeps them)'
    on_s, _ = samples(src_path, False); off_s, _ = samples(src_path, True); on_c, _ = samples(cand_path, False); off_c, _ = samples(cand_path, True)
    q2 = cand['payload_sha256'] == src['payload_sha256']
    segs_src = [s for s in src['segments'] if s['audio_frames']]
    segs_c = [s for s in cand['segments'] if s['audio_frames']]
    q9 = (sum(s['audio_frames'] for s in segs_c) == sum(s['audio_frames'] for s in segs_src)) and \
        ([s['audio_frames'] for s in segs_c] == [s['audio_frames'] for s in segs_src] or len(segs_c) < len(segs_src))
    q6 = q2 and all((s['main_data_begin'] or 0) == 0 for s in segs_src)
    p1 = json.loads(subprocess.run(['node', os.path.join(H, 'cd2', 'p1_leading.js'), cand_path], capture_output=True, text=True, check=True).stdout)
    return dict(method=method, variant=variant, candidate=dict(bytes=cand['bytes'], sha256=fsha(cand_path), errors=cand['errors']),
                Q1=dict(state=st1, checks=c1, values=v1), Q2=dict(state='PASS' if q2 else 'FAIL'), Q3=q3,
                Q5=dict(state='MEASURED', ffmpeg_samples=dict(src_on=on_s // (2 * ch), src_off=off_s // (2 * ch), cand_on=on_c // (2 * ch), cand_off=off_c // (2 * ch))),
                Q6=dict(state='PASS' if q6 else 'FAIL'), Q8=dict(state='INFO', cand_info_frames=cand['totals']['info'], cand_id3v2=cand['totals']['id3v2'], cand_id3v1=cand['totals']['id3v1']),
                Q9=dict(state='PASS' if q9 else 'FAIL', cand_segments=len(segs_c), src_segments=len(segs_src)),
                Q14_determinism=dict(state='PASS' if det_sha2 == fsha(cand_path) else 'FAIL'),
                P1=dict(state='PASS' if p1['classification'] == 'consistent' else 'FAIL', classification=p1['classification']))


rows = []
for rel in inputs:
    sp = os.path.join(root, rel); name = os.path.splitext(os.path.basename(sp))[0]
    sha0 = fsha(sp); src = ms.parse(sp)
    rej = sorted({e['code'] for e in src['errors']} | ({'mixed_mpeg_parameters'} if len(src['params']) > 1 else set()) |
                 ({'reservoir_dependency_at_segment_start'} if any((s['main_data_begin'] or 0) > 0 for s in src['segments'] if s['audio_frames']) else set()) |
                 ({'no_valid_layer3_frames'} if src['totals']['audio'] == 0 else set()))
    row = dict(input=rel, results=[])
    # A2's own validation must ALSO reject every invalid input (independent of the harness pre-check)
    tmpo = os.path.join(root, 'candidates', 'A2-cd3', name + '.probe.mp3')
    try:
        a2.repack(sp, tmpo); a2_own = 'ACCEPTED'
    except a2.Reject as e:
        a2_own = 'REJECTED: ' + str(e)
    if os.path.exists(tmpo):
        os.remove(tmpo)
    row['a2_own_validation'] = a2_own
    if rej:
        row.update(precheck='REJECTED', reasons=rej, consistent=a2_own.startswith('REJECTED'))
        row['input_unchanged'] = fsha(sp) == sha0; rows.append(row); print(name, 'REJECTED', rej, '| A2:', a2_own[:60]); continue
    row['precheck'] = 'ACCEPTED'
    for method in ('A1', 'A2'):
        variants = ['full'] + (['id3only', 'infoonly', 'padded'] if method == 'A2' and name in VARIANTS_FOR else [])
        for v in variants:
            d = os.path.join(root, 'candidates', f'{method}-cd3'); os.makedirs(d, exist_ok=True)
            c1, c2 = os.path.join(d, f'{name}.{v}.mp3'), os.path.join(d, f'{name}.{v}.run2.mp3')
            if method == 'A1':
                for c in (c1, c2):
                    subprocess.run([sp if x == 'IN' else c if x == 'OUT' else x for x in A1], check=True)
            else:
                opts = dict(full=(True, True, 'asserved'), id3only=(True, False, 'asserved'), infoonly=(False, True, 'asserved'), padded=(True, True, 'chapter'))[v]
                for c in (c1, c2):
                    a2.repack(sp, c, *opts)
            sha2 = fsha(c2); os.remove(c2)
            r = evaluate(sp, src, c1, method, v, sha2)
            row['results'].append(r)
            print(f"{name:34s} {method}-{v:8s}", {k: r[k]['state'] for k in ('Q1', 'Q2', 'Q3', 'Q6', 'Q9', 'Q14_determinism', 'P1')})
    row['input_unchanged'] = fsha(sp) == sha0
    rows.append(row)
json.dump(rows, open(out, 'w'), indent=1)
