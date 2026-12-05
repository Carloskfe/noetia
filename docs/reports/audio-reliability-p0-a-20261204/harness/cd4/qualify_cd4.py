#!/usr/bin/env python3
"""NEM-027 C/D-4 — offline qualification of A2 v2 (+ A1 reference) and the PA-CD-19 header study.

Part 1 (Q-1, Q-2, Q-3, Q-5 effects, Q-6, Q-8, Q-9, Q-14, P-1): A1 and A2 v2 (default header 'lame-compat') on every
         input; invalid inputs must be rejected by the harness pre-check AND by A2 v2 itself; inputs unchanged.
Part 2 (header study): for the study inputs, A2 v2 with each header layout; per candidate the header as read by
         (a) our parser, (b) an independent LAME-layout reader (any version string), (c) ffprobe, and decoder
         behaviour: ffmpeg gapless sample count vs source-as-served, ffmpeg start offset (PCM alignment),
         GStreamer (mpegaudioparse + avdec_mp3) sample count and gst-discoverer duration.
Candidates: <root>/work/candidates-cd4/{A1-cd4,A2v2-cd4,A2v2-hdr-cd4}/ (inside the A2 v2 approved workspace) (must not pre-exist: A2 v2 never overwrites).
Run-2 determinism copies are removed through harness/cd4/safe_cleanup.py checks.
usage: qualify_cd4.py <cd-root> <harness-dir> <out.json> <input-relpath>...
"""
import hashlib, importlib.util, json, os, subprocess, sys

root, H, out = sys.argv[1:4]
inputs = sys.argv[4:]


def load(n, p):
    s = importlib.util.spec_from_file_location(n, p); m = importlib.util.module_from_spec(s); s.loader.exec_module(m); return m


ms = load('ms', os.path.join(H, 'cd2', 'mpeg_stream.py'))
pc = load('pc', os.path.join(H, 'cd2', 'pcm_compare.py'))
a2 = load('a2v2', os.path.join(H, 'cd4', 'a2_repack.py'))
sc = load('sc', os.path.join(H, 'cd4', 'safe_cleanup.py'))
A1 = ['ffmpeg', '-nostdin', '-hide_banner', '-loglevel', 'error', '-y', '-i', 'IN', '-map', '0:a:0', '-c:a', 'copy',
      '-map_metadata', '-1', '-id3v2_version', '0', '-write_xing', '1', 'OUT']
STUDY = {'filipenses-localdev', 'I-single-file', 'J-mpeg1-44k-stereo-concat', 'N-mpeg2-24k-mono-concat', 'L-mpeg25-8k-mono-concat', 'S24c-mpeg2-24k-single'}


def fsha(p):
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        for c in iter(lambda: f.read(1 << 20), b''):
            h.update(c)
    return h.hexdigest()


def remove_generated(p):
    r = sc.check(p)
    if r:
        raise SystemExit(f'cleanup refused for {p}: {r}')
    os.remove(p)


def pcm(path, ch, manual=False):
    cmd = ['ffmpeg', '-nostdin', '-loglevel', 'quiet'] + (['-flags2', '+skip_manual'] if manual else []) + ['-i', path, '-t', '10', '-ac', '1', '-f', 's16le', '-']
    return subprocess.run(cmd, capture_output=True).stdout


def nsamples(path, ch, manual=False):
    cmd = ['ffmpeg', '-nostdin', '-loglevel', 'quiet'] + (['-flags2', '+skip_manual'] if manual else []) + ['-i', path, '-f', 's16le', '-']
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE); n = 0
    for c in iter(lambda: p.stdout.read(1 << 16), b''):
        n += len(c)
    p.stdout.close(); p.wait(); return n // (2 * ch)


def gst_samples(path, ch):
    p = subprocess.Popen(['gst-launch-1.0', '-q', 'filesrc', f'location={path}', '!', 'mpegaudioparse', '!', 'avdec_mp3', '!', 'audioconvert', '!',
                          f'audio/x-raw,format=S16LE,channels={ch}', '!', 'fdsink', 'fd=1'], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    n = 0
    for c in iter(lambda: p.stdout.read(1 << 16), b''):
        n += len(c)
    p.stdout.close(); p.wait(); return n // (2 * ch)


def gst_duration(path):
    r = subprocess.run(['gst-discoverer-1.0', path], capture_output=True, text=True)
    for line in r.stdout.splitlines():
        if line.strip().startswith('Duration:'):
            hh, mm, ss = line.split(':', 1)[1].strip().split(':')
            return round(int(hh) * 3600 + int(mm) * 60 + float(ss), 6)
    return None


def ffprobe(path):
    r = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration:stream=duration,start_time', '-of', 'json', path], capture_output=True, text=True)
    j = json.loads(r.stdout or '{}')
    return dict(format_duration=float(j.get('format', {}).get('duration', 'nan')), stream_start=j.get('streams', [{}])[0].get('start_time'))


def start_offset(src_pcm, cand_pcm):
    """Integer-sample offset of candidate vs source decoded PCM (mono), searched within +-4096 samples on the first 2 s."""
    import array
    a, b = array.array('h', src_pcm[:8 * 22050 * 2]), array.array('h', cand_pcm[:8 * 22050 * 2])
    n = min(len(a), len(b)) - 8192
    if n < 4096:
        return None
    best, bo = None, None
    seg = a[8192:8192 + 4096]
    for off in sorted(range(-4096, 4097), key=abs):
        s = 8192 + off
        if s < 0 or s + 4096 > len(b):
            continue
        d = sum(abs(x - y) for x, y in zip(seg, b[s:s + 4096]))
        if best is None or d < best:
            best, bo = d, off
            if d == 0:
                break
    return dict(offset_samples=bo, exact=best == 0)


def first_frame(path):
    for k, at, fr, h in a2.frame_iter(path):
        return fr, h


def header_row(sp, cp, ch, src_on):
    fr, h = first_frame(cp)
    ours = ms.parse(cp)['segments'][0]['info'] or {}
    indep = a2.read_lame_ext(fr, h)
    c_on = nsamples(cp, ch)
    return dict(our_parser=dict((k, ours.get(k)) for k in ('tag', 'frames', 'bytes', 'encoder', 'delay', 'padding')),
                independent=dict((k, v) for k, v in indep.items() if k != 'toc'), toc0=indep['toc'][0],
                ffprobe=ffprobe(cp), ffmpeg_samples=c_on, ffmpeg_samples_minus_source=c_on - src_on,
                ffmpeg_start_offset=start_offset(pcm(sp, ch), pcm(cp, ch)), gst_samples=gst_samples(cp, ch), gst_duration_s=gst_duration(cp))


rows, study = [], []
for rel in inputs:
    sp = os.path.join(root, rel); name = os.path.splitext(os.path.basename(sp))[0]
    sha0 = fsha(sp); src = ms.parse(sp)
    ch = 2 if any('stereo' in p for p in src['params']) else 1
    rej = sorted({e['code'] for e in src['errors']} | ({'mixed_mpeg_parameters'} if len(src['params']) > 1 else set()) |
                 ({'reservoir_dependency_at_segment_start'} if any((s['main_data_begin'] or 0) > 0 for s in src['segments'] if s['audio_frames']) else set()) |
                 ({'no_valid_layer3_frames'} if src['totals']['audio'] == 0 else set()))
    row = dict(input=rel, results=[])
    probe = os.path.join(root, 'work', 'candidates-cd4', 'A2v2-cd4', name + '.probe.mp3')
    os.makedirs(os.path.dirname(probe), exist_ok=True)
    try:
        a2.repack(sp, probe); own = 'ACCEPTED'; remove_generated(probe)
    except a2.Reject as e:
        own = 'REJECTED: ' + str(e)
    row['a2v2_own_validation'] = own
    if rej or own.startswith('REJECTED'):
        row.update(precheck='REJECTED' if rej else 'ACCEPTED', reasons=rej, a2v2_rejects=own.startswith('REJECTED'),
                   consistent=bool(rej) == own.startswith('REJECTED'))
        if not row['consistent']:
            row['state'] = 'DISCREPANCY'          # pre-check and A2 v2 disagree: reported, never silently counted
        row['input_unchanged'] = fsha(sp) == sha0; rows.append(row); print(name, 'precheck', rej, '| A2v2:', own[:80]); continue
    row['precheck'] = 'ACCEPTED'
    src_on, src_off = nsamples(sp, ch), nsamples(sp, ch, True)
    for method in ('A1', 'A2v2'):
        d = os.path.join(root, 'work', 'candidates-cd4', f'{method}-cd4'); os.makedirs(d, exist_ok=True)
        c1, c2 = os.path.join(d, f'{name}.mp3'), os.path.join(d, f'{name}.run2.mp3')
        if method == 'A1':
            for c in (c1, c2):
                subprocess.run([sp if x == 'IN' else c if x == 'OUT' else x for x in A1], check=True)
            rep = None
        else:
            rep = a2.repack(sp, c1); a2.repack(sp, c2)
        det = fsha(c1) == fsha(c2); remove_generated(c2)
        cand = ms.parse(c1)
        inner_src = 2 * max(0, sum(1 for s in src['segments'] if s['audio_frames']) - 1)
        inner_cand = 2 * max(0, sum(1 for s in cand['segments'] if s['audio_frames']) - 1) + 2 * cand['totals']['info']
        q3 = pc.compare(sp, c1, src['segments'][0]['sr'], ch, inner_src, inner_cand)
        seg0 = cand['segments'][0]; lead = seg0['info'] or {}
        naud, nphys, ninfo = cand['totals']['audio'], cand['totals']['physical'], cand['totals']['info']
        enc = lead.get('encoder') or ''
        exp_xf = (nphys - 1) if enc.startswith(('Lavf', 'Lavc')) else naud
        toc = seg0['toc'] or []
        q1c = dict(xframes_convention=lead.get('frames') == exp_xf, xbytes=lead.get('bytes') == cand['bytes'],
                   toc=len(toc) == 100 and toc[0] == 0 and all(a <= b for a, b in zip(toc, toc[1:])), audio_frames_preserved=naud == src['totals']['audio'])
        p1 = json.loads(subprocess.run(['node', os.path.join(H, 'cd2', 'p1_leading.js'), c1], capture_output=True, text=True, check=True).stdout)
        segs_s = [s['audio_frames'] for s in src['segments'] if s['audio_frames']]
        c_on, c_off = nsamples(c1, ch), nsamples(c1, ch, True)
        r = dict(method=method, candidate=dict(bytes=cand['bytes'], sha256=fsha(c1), errors=cand['errors'], info_frames=ninfo, id3v2=cand['totals']['id3v2'], id3v1=cand['totals']['id3v1']),
                 Q1=dict(state='PASS' if all(q1c.values()) else 'FAIL', checks=q1c, inner_info=ninfo - (1 if seg0['info'] else 0)),
                 Q2=dict(state='PASS' if cand['payload_sha256'] == src['payload_sha256'] else 'FAIL'), Q3=q3,
                 Q5=dict(state='MEASURED', ffmpeg_samples=dict(src_on=src_on, src_off=src_off, cand_on=c_on, cand_off=c_off)),
                 Q6=dict(state='PASS' if cand['payload_sha256'] == src['payload_sha256'] else 'FAIL'),
                 Q8=dict(state='INFO', retained_inner_info=ninfo - (1 if seg0['info'] else 0), retained_id3=cand['totals']['id3v2'] + cand['totals']['id3v1']),
                 Q9=dict(state='PASS' if sum(s['audio_frames'] for s in cand['segments']) == sum(segs_s) else 'FAIL'),
                 Q14_determinism=dict(state='PASS' if det else 'FAIL'), P1=dict(state='PASS' if p1['classification'] == 'consistent' else 'FAIL', classification=p1['classification']))
        if rep:
            r['a2v2'] = dict((k, rep[k]) for k in ('header', 'delay', 'padding', 'cbr', 'verified_before_publication'))
        row['results'].append(r)
        print(f'{name:34s} {method:5s}', {k: r[k]['state'] for k in ('Q1', 'Q2', 'Q3', 'Q6', 'Q9', 'Q14_determinism', 'P1')})
    if name in STUDY:
        s = dict(input=rel, source=dict(ffmpeg_samples=src_on, ffprobe=ffprobe(sp), gst_samples=gst_samples(sp, ch), gst_duration_s=gst_duration(sp),
                                        lead_info=dict((k, (src['segments'][0]['info'] or {}).get(k)) for k in ('tag', 'frames', 'encoder', 'delay', 'padding'))),
                 variants={})
        s['variants']['A1'] = header_row(sp, os.path.join(root, 'work', 'candidates-cd4', 'A1-cd4', f'{name}.mp3'), ch, src_on)
        hd_dir = os.path.join(root, 'work', 'candidates-cd4', 'A2v2-hdr-cd4'); os.makedirs(hd_dir, exist_ok=True)
        for hd in ('lame-compat', 'lame-nocrc', 'honest', 'xing-only'):
            cp = os.path.join(hd_dir, f'{name}.{hd}.mp3')
            a2.repack(sp, cp, header=hd)
            s['variants']['A2v2-' + hd] = header_row(sp, cp, ch, src_on)
        study.append(s)
        print(' header study', name, {k: (v['ffmpeg_samples_minus_source'], (v['ffmpeg_start_offset'] or {}).get('offset_samples'), v['gst_samples'], v['gst_duration_s']) for k, v in s['variants'].items()})
    row['input_unchanged'] = fsha(sp) == sha0
    rows.append(row)
json.dump(dict(rows=rows, header_study=study), open(out, 'w'), indent=1)
