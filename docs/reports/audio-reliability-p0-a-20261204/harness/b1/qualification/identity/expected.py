#!/usr/bin/env python3
"""NEM-027 B.1 — expected values for the identity tool, computed independently of it.

Per chapter FILE (before concatenation): frame count from ffprobe (-count_packets; ffmpeg's mp3
demuxer consumes the Xing/Info frame), sample rate from ffprobe, start byte = cumulative file
sizes, audio-payload sha256 = file bytes minus the ID3v2 tag (size from its header), minus a
trailing 128-byte ID3v1 block, minus the first frame when it carries Xing/Info.
usage: expected.py <fixture-dir>  (reads <fixture-dir>/.work/manifest.txt) > expected.json
"""
import hashlib
import json
import os
import subprocess
import sys

fx = sys.argv[1]
work = os.path.join(fx, '.work')
NAMES = {'A': 'A-concat', 'B': 'B-same-audio-other-tags', 'C': 'C-other-audio-same-durations',
         'D': 'D-id3v1-trailers', 'E': 'E-mixed-sample-rates', 'F': 'F-junk-between',
         'G': 'G-large-id3', 'I': 'I-single-file'}


def probe(path):
    out = subprocess.run(['ffprobe', '-v', 'error', '-count_packets', '-select_streams', 'a:0', '-show_entries',
                          'stream=nb_read_packets,sample_rate', '-of', 'json', path],
                         check=True, capture_output=True, text=True).stdout
    st = json.loads(out)['streams'][0]
    return int(st['nb_read_packets']), int(st['sample_rate'])


def payload(path):
    b = open(path, 'rb').read()
    p = 0
    if b[:3] == b'ID3':
        size = (b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9]
        p = 10 + size + (10 if b[3] == 4 and b[5] & 0x10 else 0)
    end = len(b) - 128 if b[-128:-125] == b'TAG' else len(b)
    h = (b[p + 1] >> 3) & 3
    mono = ((b[p + 3] >> 6) & 3) == 3
    side = (17 if mono else 32) if h == 3 else (9 if mono else 17)
    tagpos = p + 4 + side
    if b[tagpos:tagpos + 4] in (b'Xing', b'Info'):
        ver = h
        rates = {3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000]}
        kb = {3: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
              2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]}
        sr = rates[ver][(b[p + 2] >> 2) & 3]
        kbps = (kb[3] if ver == 3 else kb[2])[(b[p + 2] >> 4) & 15]
        spf = 1152 if ver == 3 else 576
        p += (spf // 8) * kbps * 1000 // sr + ((b[p + 2] >> 1) & 1)
    return b[p:end]


result = {}
for line in open(os.path.join(work, 'manifest.txt')):
    key, parts = line.strip().split(':')
    off, chapters, total = 0, [], hashlib.sha256()
    for part in parts.split(','):
        if part.startswith('JUNK'):
            off += int(part[4:])
            continue
        path = os.path.join(work, part + '.mp3')
        frames, sr = probe(path)
        pl = payload(path)
        total.update(pl)
        spf = 1152 if sr >= 32000 else 576   # PA-CD-01: MPEG-1 (32/44.1/48 kHz) 1152, MPEG-2/2.5 576
        chapters.append(dict(startByte=off, audioFrames=frames, sampleRate=sr,
                             durationSeconds=round(frames * spf / sr, 3),
                             payloadSha256_16=hashlib.sha256(pl).hexdigest()[:16]))
        off += os.path.getsize(path)
    result[NAMES[key]] = dict(chapters=chapters, payloadSha256_16=total.hexdigest()[:16])
result['_note'] = 'computed by expected.py from the chapter files, independently of the tool'
print(json.dumps(result, indent=1))
