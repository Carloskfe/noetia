#!/usr/bin/env python3
"""NEM-027 C/D-2 — decoded-PCM comparison that cannot PASS on decoder failure (PA-CD-08).

decode(path, expect_sr, expect_ch, inner_blocks, decoder=None) streams s16le PCM from the decoder
(default ffmpeg), computing per-second and total SHA-256 incrementally, and returns ok=False when:
  - the decoder exits non-zero, or is killed;
  - no PCM is produced;
  - the byte count is not a multiple of 2 x channels (invalid sample alignment);
  - ffprobe's sample rate / channel count differ from the parser's expectation;
  - stderr contains any diagnostic that is not on the permitted list, or permitted diagnostics
    exceed what the input's retained inner metadata can explain.
Permitted, understood diagnostics (ffmpeg 8.0.1, from C/D-1 evidence): for each retained inner
ID3v2/ID3v1 block the mp3 decoder may print 'Header missing' and 'Error submitting packet to decoder:
Invalid data found when processing input'; the ID3 demuxer may print 'Incorrect BOM value' /
'Error reading comment frame, skipped' for comment frames. Anything else is fatal.
compare(src, cand, ...) is PASS only if both decodes are ok, sample counts are equal and digests equal.
"""
import hashlib, json, re, subprocess

PERMITTED_PER_BLOCK = [re.compile(r'Header missing'),
                       re.compile(r'Error submitting packet to decoder: Invalid data found when processing input')]
PERMITTED_TAG = [re.compile(r'Incorrect BOM value'), re.compile(r'Error reading comment frame, skipped')]


def probe(path, ffprobe='ffprobe'):
    out = subprocess.run([ffprobe, '-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=sample_rate,channels',
                          '-of', 'json', path], capture_output=True, text=True)
    if out.returncode != 0:
        return None
    try:
        s = json.loads(out.stdout)['streams'][0]
        return int(s['sample_rate']), int(s['channels'])
    except (KeyError, IndexError, ValueError):
        return None


def decode(path, expect_sr, expect_ch, inner_blocks, decoder=None, ffprobe='ffprobe'):
    res = dict(ok=False, errors=[], samples=0, per_second=[], sha256=None, permitted_diagnostics=0, rc=None)
    pr = probe(path, ffprobe) if decoder is None else (expect_sr, expect_ch)
    if pr is None:
        res['errors'].append('probe_failed'); return res
    if pr != (expect_sr, expect_ch):
        res['errors'].append(f'stream_params_mismatch:{pr}!={(expect_sr, expect_ch)}')
    cmd = decoder or ['ffmpeg', '-nostdin', '-hide_banner', '-loglevel', 'error', '-i', path, '-f', 's16le', '-']
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    per = expect_sr * expect_ch * 2
    total, buf, n = hashlib.sha256(), bytearray(), 0
    while True:
        c = p.stdout.read(1 << 16)
        if not c:
            break
        n += len(c); total.update(c); buf += c
        while len(buf) >= per:
            res['per_second'].append(hashlib.sha256(buf[:per]).hexdigest()[:16]); del buf[:per]
    if buf:
        res['per_second'].append(hashlib.sha256(bytes(buf)).hexdigest()[:16])
    err = p.stderr.read().decode('utf-8', 'replace')
    res['rc'] = p.wait()
    p.stdout.close(); p.stderr.close()
    lines = [l.strip() for l in err.splitlines() if l.strip()]
    block_lines = sum(1 for l in lines if any(r.search(l) for r in PERMITTED_PER_BLOCK))
    tag_lines = sum(1 for l in lines if any(r.search(l) for r in PERMITTED_TAG))
    other = [l for l in lines if not any(r.search(l) for r in PERMITTED_PER_BLOCK + PERMITTED_TAG)]
    res['permitted_diagnostics'] = block_lines + tag_lines
    if res['rc'] != 0:
        res['errors'].append(f'decoder_exit_{res["rc"]}')
    if n == 0:
        res['errors'].append('empty_pcm')
    if n % (2 * expect_ch):
        res['errors'].append('invalid_sample_alignment')
    if other:
        res['errors'].append('unpermitted_diagnostics:' + ' | '.join(other[:3]))
    if block_lines > 2 * inner_blocks:
        res['errors'].append(f'permitted_diagnostics_exceed_inner_blocks:{block_lines}>{2 * inner_blocks}')
    res['samples'] = n // (2 * expect_ch) if expect_ch else 0
    res['sha256'] = total.hexdigest()
    res['ok'] = not res['errors']
    return res


def compare(src, cand, expect_sr, expect_ch, inner_src, inner_cand, dec_src=None, dec_cand=None):
    a = decode(src, expect_sr, expect_ch, inner_src, dec_src)
    b = decode(cand, expect_sr, expect_ch, inner_cand, dec_cand)
    if not (a['ok'] and b['ok']):
        state = 'FAIL'
        why = 'decoder_failure'
    elif a['samples'] != b['samples']:
        state, why = 'FAIL', 'sample_count_differs'
    elif a['sha256'] != b['sha256']:
        state, why = 'FAIL', 'pcm_differs'
    else:
        state, why = 'PASS', 'identical_complete_pcm'
    first = next((i for i, (x, y) in enumerate(zip(a['per_second'], b['per_second'])) if x != y), None)
    return dict(state=state, reason=why, first_differing_second=first,
                source={k: a[k] for k in ('ok', 'errors', 'samples', 'sha256', 'rc', 'permitted_diagnostics')},
                candidate={k: b[k] for k in ('ok', 'errors', 'samples', 'sha256', 'rc', 'permitted_diagnostics')})
