#!/usr/bin/env python3
"""NEM-027 C/D-5 FA-0 — runs INSIDE the offline container (network none) with the MFA environment's Python.
1. Decodes ONE 16 kHz mono PCM analysis copy of the asset (ffmpeg honours the LAME gapless trim = the
   source-as-served timeline used by method A and the spec). Analysis copy only; never a replacement asset.
2. Recording/speaker inspection per source segment: median F0 of voiced frames (librosa.yin), RMS level, spectral
   centroid, measured on the analysis copy. Used to justify the speaker grouping; no audio is changed.
3. Writes the B1 and B2 corpora (speaker directory = source segment) from fa0-spec.json.
4. One `mfa align` attempt per strategy (-j 2, sqlite, G2P for out-of-vocabulary words), timed.
usage: fa0_build_align.py <fa0-dir> <asset> <models-dir>"""
import json, os, resource, subprocess, sys, time
import numpy as np, soundfile as sf, librosa
fa0, asset, models = sys.argv[1:4]
spec = json.load(open(os.path.join(fa0, 'fa0-spec.json')))
SR = 16000
wav = os.path.join(fa0, 'analysis-16k.wav')
subprocess.run(['ffmpeg', '-nostdin', '-loglevel', 'error', '-y', '-i', asset, '-ac', '1', '-ar', str(SR), '-c:a', 'pcm_s16le', wav], check=True)
x, sr = sf.read(wav, dtype='float32'); assert sr == SR
insp = []
for s in spec['segments']:
    seg = x[int(s['start'] * SR):int(s['end'] * SR)]
    f0 = librosa.yin(seg, fmin=60, fmax=400, sr=SR, frame_length=1024, hop_length=320)
    rms = librosa.feature.rms(y=seg, frame_length=1024, hop_length=320)[0][:len(f0)]
    voiced = rms > np.percentile(rms, 60)
    cen = librosa.feature.spectral_centroid(y=seg, sr=SR, n_fft=1024, hop_length=320)[0][:len(f0)]
    insp.append(dict(segment=s['index'], seconds=round(s['end'] - s['start'], 2), median_f0_hz=round(float(np.median(f0[voiced])), 1),
                     f0_iqr_hz=[round(float(np.percentile(f0[voiced], 25)), 1), round(float(np.percentile(f0[voiced], 75)), 1)],
                     rms_dbfs=round(float(20 * np.log10(np.sqrt(np.mean(seg ** 2)) + 1e-12)), 2),
                     median_centroid_hz=round(float(np.median(cen[voiced])), 1)))
json.dump(insp, open(os.path.join(fa0, 'speaker-inspection.json'), 'w'), indent=1)
res = dict(analysis_copy=dict(samples=len(x), seconds=round(len(x) / SR, 4)), strategies={})
for B in ('B1', 'B2'):
    corp = os.path.join(fa0, 'corpus', B)
    for u in spec['utterances'][B]:
        d = os.path.join(corp, u['speaker']); os.makedirs(d, exist_ok=True)
        a, b = u['window']
        sf.write(os.path.join(d, u['id'] + '.wav'), x[int(round(a * SR)):int(round(b * SR))], SR, subtype='PCM_16')
        open(os.path.join(d, u['id'] + '.lab'), 'w', encoding='utf-8').write(' '.join(t['norm'] for t in u['tokens']) + '\n')
    out = os.path.join(fa0, 'out', B)
    env = dict(os.environ, MFA_ROOT_DIR=os.path.join(fa0, 'mfa_root', B))
    cmd = ['mfa', 'align', corp, os.path.join(models, 'spanish_mfa_v2.0.0a.dict'), os.path.join(models, 'spanish_mfa_acoustic_v2.0.0a.zip'), out,
           '--g2p_model_path', os.path.join(models, 'spanish_latin_america_mfa_g2p_v2.0.0a.zip'), '--output_format', 'json',
           '-j', '2', '--clean', '--no_use_postgres', '--beam', '100', '--retry_beam', '400', '--no_quiet']
    r0 = resource.getrusage(resource.RUSAGE_CHILDREN); t0 = time.time()
    p = subprocess.run(cmd, env=env, capture_output=True, text=True)
    r1 = resource.getrusage(resource.RUSAGE_CHILDREN)
    open(os.path.join(fa0, f'mfa-{B}.log'), 'w').write(p.stdout[-20000:] + '\n--- stderr ---\n' + p.stderr[-20000:])
    audio_s = sum(u['window'][1] - u['window'][0] for u in spec['utterances'][B])
    res['strategies'][B] = dict(rc=p.returncode, command=' '.join(cmd[:2] + ['<corpus>', '<dict>', '<acoustic>', '<out>'] + cmd[7:]), wall_s=round(time.time() - t0, 2),
                                cpu_user_s=round(r1.ru_utime - r0.ru_utime, 2), cpu_sys_s=round(r1.ru_stime - r0.ru_stime, 2),
                                max_child_rss_mib=round(r1.ru_maxrss / 1024, 1), utterances=len(spec['utterances'][B]), audio_s=round(audio_s, 2))
    print(B, res['strategies'][B], flush=True)
json.dump(res, open(os.path.join(fa0, 'fa0-run.json'), 'w'), indent=1)
