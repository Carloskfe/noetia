#!/usr/bin/env python3
"""NEM-027 A.1 — build the audio-header qualification fixtures (scratch only, never committed).
usage: python3 -I make-fixtures.py <out-dir> [<existing-local-concatenated.mp3>]
Needs host ffmpeg. Synthetic audio is generated tones; no third-party content is created.
The optional second argument is the existing local dev object (Filipenses, concatenated
LibriVox chapters) used for fixture 2b and the lossless-remux control 3b."""
import os, struct, subprocess, sys

out = sys.argv[1]; os.makedirs(out, exist_ok=True)
existing = sys.argv[2] if len(sys.argv) > 2 else None
P = lambda n: os.path.join(out, n)

def ff(*args):
    subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', *args], check=True)

def tone(name, seconds, *enc, freq=440):
    ff('-f', 'lavfi', '-i', f'sine=frequency={freq}:duration={seconds}', *enc, P(name))

def synchsafe(n):
    return bytes([(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f])

def id3_tag(payload: bytes) -> bytes:
    return b'ID3\x04\x00\x00' + synchsafe(len(payload)) + payload

def txxx(desc: bytes, value: bytes) -> bytes:   # ID3v2.4 TXXX frame
    body = b'\x03' + desc + b'\x00' + value
    return b'TXXX' + synchsafe(len(body)) + b'\x00\x00' + body

def read(n): return open(P(n), 'rb').read()
def write(n, b): open(P(n), 'wb').write(b)

L3_22k_mono = ['-ar', '22050', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '64k']   # LibriVox-like MPEG-2
L3_44k_st   = ['-ar', '44100', '-ac', '2', '-c:a', 'libmp3lame', '-b:a', '128k']  # MPEG-1 stereo

# 1. valid single-file MP3 (CBR -> "Info" header), MPEG-1 stereo
tone('01-valid-single.mp3', 30, *L3_44k_st)
# 1b. valid VBR (-> "Xing" header), MPEG-1 mono (17-byte side info)
tone('01b-valid-vbr-mono.mp3', 20, '-ar', '44100', '-ac', '1', '-c:a', 'libmp3lame', '-q:a', '5')
# 2. concatenated chapters with stale first-chapter header (byte concatenation, as in F01)
for i, (sec, f) in enumerate([(20, 330), (15, 440), (25, 550)]):
    tone(f'_ch{i}.mp3', sec, *L3_22k_mono, freq=f)
write('02-concat-stale-header.mp3', b''.join(read(f'_ch{i}.mp3') for i in range(3)))
# 3. lossless remux control of fixture 2 (stream copy; fresh header for the whole stream)
ff('-i', P('02-concat-stale-header.mp3'), '-c', 'copy', '-map_metadata', '-1', P('03-remux-control.mp3'))
if existing:
    write('02b-existing-local-concat.mp3', open(existing, 'rb').read())
    ff('-i', P('02b-existing-local-concat.mp3'), '-c', 'copy', '-map_metadata', '-1', P('03b-existing-local-remux.mp3'))
# 4. MP3 without Xing/Info
tone('04-no-xing.mp3', 30, *L3_22k_mono, '-write_xing', '0')
# 5. truncated and malformed headers
src = read('01-valid-single.mp3')
id3_end = 10 + ((src[6] << 21) | (src[7] << 14) | (src[8] << 7) | src[9]) if src[:3] == b'ID3' else 0
write('05a-id3-size-exceeds-object.mp3', b'ID3\x04\x00\x00' + synchsafe(5_000_000) + b'\x00' * 200)
write('05b-id3-not-synchsafe.mp3', b'ID3\x04\x00\x00\x00\x00\x8f\x10' + src[10:])
xing_at = src.find(b'Info', id3_end)
write('05c-xing-truncated.mp3', src[:xing_at + 10])               # header cut inside the flags/frames
write('05d-no-sync-garbage.mp3', bytes((i * 37 + 11) % 251 for i in range(40_000)))
write('05e-truncated-after-id3.mp3', src[:id3_end + 3])
# 6./7./8./9. transport behaviours: same valid bytes, behaviour chosen by the fake server per key
for n in ['06-bad-content-range.mp3', '06b-no-content-range.mp3', '07-range-ignored.mp3', '09-timeout.mp3']:
    write(n, src if not n.startswith('07') else src + bytes(40_000_000))   # 07 is large (40 MB): proves the byte cap
# 8. missing object: deliberately not created ("08-missing.mp3")
# 10. unsupported formats
tone('10a-aac.m4a', 5, '-c:a', 'aac', '-b:a', '64k')
tone('10b-opus.ogg', 5, '-c:a', 'libopus', '-b:a', '32k')
tone('10c-flac.flac', 5, '-c:a', 'flac')
tone('10d-adts.aac', 5, '-c:a', 'aac', '-f', 'adts')
# 11. false-positive "Xing"/"Info" byte sequences outside the structural position
noxing = read('04-no-xing.mp3')
fake = b'Xing' + struct.pack('>III', 3, 99, 12345) + b' Info' + struct.pack('>III', 3, 7, 999)
write('11-false-positive-xing.mp3', id3_tag(txxx(b'comment', fake)) + noxing)          # inside the ID3 tag
nx_id3_end = 10 + ((noxing[6] << 21) | (noxing[7] << 14) | (noxing[8] << 7) | noxing[9]) if noxing[:3] == b'ID3' else 0
f0 = noxing.index(b'\xff', nx_id3_end)                                                # first frame sync
b11 = bytearray(noxing); b11[f0 + 250:f0 + 250 + len(fake)] = fake                     # inside frame-2 audio data
write('11b-false-positive-xing-in-audio.mp3', bytes(b11))
write('11c-false-positive-xing-in-junk.mp3', noxing[:f0] + bytes(16) + fake + bytes(16) + noxing[f0:])  # junk before 1st frame
# 12. large ID3 tag (128 KiB "cover art") -> header beyond the first window
write('12-large-id3.mp3', id3_tag(txxx(b'cover', bytes(131_072))) + src[id3_end:])
for f in os.listdir(out):
    if f.startswith('_'): os.remove(P(f))
print('\n'.join(f'{os.path.getsize(P(f)):>10}  {f}' for f in sorted(os.listdir(out))))
