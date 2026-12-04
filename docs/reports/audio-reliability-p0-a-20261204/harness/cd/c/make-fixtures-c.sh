#!/usr/bin/env bash
# NEM-027 C/D-1 — Checkpoint C local fixtures (synthetic encoding for TEST INPUTS ONLY).
# usage: make-fixtures-c.sh <cd-root> <filipenses-local.mp3> <b1-identity-fixture-dir>
# Builds <cd-root>/inputs/{L1,L2,L3} (L-4 is built separately by build-large.sh under the lock).
# Concatenated objects are byte concatenations of chapter files, as migrate-audio-to-minio.ts does.
set -euo pipefail
ROOT="$1"; FIL="$2"; IDFX="$3"; HERE="$(cd "$(dirname "$0")" && pwd)"
IN="$ROOT/inputs"; W="$ROOT/work/fixtures-c"; rm -rf "$W"; mkdir -p "$IN/L1" "$IN/L2" "$IN/L3" "$W"
chmod -R u+w "$IN" 2>/dev/null || true
cp "$FIL" "$IN/L1/filipenses-localdev.mp3"
for f in "$IDFX"/*.mp3; do case "$(basename "$f")" in R-*) ;; *) cp "$f" "$IN/L2/";; esac; done
enc() { # name seconds seed rate channels bitrate [extra]
  ffmpeg -nostdin -loglevel error -y -f lavfi -i "anoisesrc=d=$2:c=pink:r=$4:a=0.25:seed=$3" \
    -f lavfi -i "sine=f=$((180 + $3 * 41)):d=$2:r=$4" -filter_complex "amix=inputs=2" -ac "$5" -ar "$4" \
    -c:a libmp3lame -b:a "$6" ${7:-} -metadata title="ch $1" -id3v2_version 3 "$W/$1.mp3"
}
# MPEG-1 44.1 kHz stereo, 3 chapters (1152 samples/frame)
enc m1a 4.2 21 44100 2 128k; enc m1b 6.1 22 44100 2 128k; enc m1c 3.3 23 44100 2 128k
cat "$W/m1a.mp3" "$W/m1b.mp3" "$W/m1c.mp3" > "$IN/L3/J-mpeg1-44k-stereo-concat.mp3"
cp "$W/m1b.mp3" "$IN/L3/K-mpeg1-44k-stereo-single.mp3"
# MPEG-2.5 8 kHz and 11.025 kHz mono (576 samples/frame)
enc m25a 5.0 31 8000 1 16k; enc m25b 4.0 32 8000 1 16k
cat "$W/m25a.mp3" "$W/m25b.mp3" > "$IN/L3/L-mpeg25-8k-mono-concat.mp3"
enc m25c 4.4 33 11025 1 24k; cp "$W/m25c.mp3" "$IN/L3/M-mpeg25-11k-mono-single.mp3"
# MPEG-2 24 kHz mono chapters (P-1 reported 192-byte frames) and a 22.05/24 kHz mixed object
enc m24a 4.0 41 24000 1 64k; enc m24b 3.5 42 24000 1 64k; enc m22a 3.0 43 22050 1 64k
cat "$W/m24a.mp3" "$W/m24b.mp3" > "$IN/L3/N-mpeg2-24k-mono-concat.mp3"
cat "$W/m22a.mp3" "$W/m24a.mp3" > "$IN/L3/O-mixed-22k-24k-concat.mp3"
# Reservoir negative: chapter A + chapter B cut at a frame whose main_data_begin > 0
enc resa 3.0 51 22050 1 64k; enc resb 6.0 52 22050 1 48k
python3 -I - "$W/resa.mp3" "$W/resb.mp3" "$IN/L3/P-reservoir-dependency-at-boundary.mp3" "$HERE/mpeg_frames.py" <<'PY'
import sys, importlib.util
spec = importlib.util.spec_from_file_location('m', sys.argv[4]); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
a = open(sys.argv[1], 'rb').read(); b = open(sys.argv[2], 'rb').read()
p = 0
if b[:3] == b'ID3':
    p = 10 + ((b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9])
k = 0; cut = None
while p < len(b):
    h = m.header(b, p)
    if not h: break
    if k > 40 and not m.xing(b, p, h) and m.main_data_begin(b, p, h) > 0:
        cut = p; break
    p += h['len']; k += 1
assert cut, 'no frame with main_data_begin > 0 found'
open(sys.argv[3], 'wb').write(a + b[cut:])
print('reservoir cut at byte', cut, 'main_data_begin', m.main_data_begin(b, cut, m.header(b, cut)))
PY
# Reservoir negative P2: chapter A + chapter B's ID3v2 + Info frame + B's frames from the cut on
# (frames removed AFTER a segment start, so the segment's first audio frame depends on missing bytes)
python3 -I - "$W/resa.mp3" "$W/resb.mp3" "$IN/L3/P2-reservoir-after-segment-start.mp3" "$HERE/mpeg_frames.py" <<'PY'
import sys, importlib.util
spec = importlib.util.spec_from_file_location('m', sys.argv[4]); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
a = open(sys.argv[1], 'rb').read(); b = open(sys.argv[2], 'rb').read()
p = 10 + ((b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9]) if b[:3] == b'ID3' else 0
h = m.header(b, p); assert m.xing(b, p, h); info_end = p + h['len']
q, k, cut = info_end, 0, None
while q < len(b):
    h = m.header(b, q)
    if not h: break
    if k > 40 and m.main_data_begin(b, q, h) > 0: cut = q; break
    q += h['len']; k += 1
open(sys.argv[3], 'wb').write(a + b[:info_end] + b[cut:])
print('P2: segment start main_data_begin', m.main_data_begin(b, cut, m.header(b, cut)))
PY
# Free-format negative: every frame header's bitrate index set to 0 (frame length becomes implicit)
python3 -I - "$W/m22a.mp3" "$IN/L3/Q-free-format-patched.mp3" "$HERE/mpeg_frames.py" <<'PY'
import sys, importlib.util
spec = importlib.util.spec_from_file_location('m', sys.argv[3]); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
b = bytearray(open(sys.argv[1], 'rb').read()); p = 0
if b[:3] == b'ID3':
    p = 10 + ((b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9])
n = 0
while p < len(b):
    h = m.header(bytes(b), p)
    if not h: break
    b[p + 2] &= 0x0F; p += h['len']; n += 1
open(sys.argv[2], 'wb').write(bytes(b)); print('free-format frames patched', n)
PY
# Corrupted-region negative: 4,096 random bytes overwritten in the middle of the Filipenses copy
python3 -I - "$IN/L1/filipenses-localdev.mp3" "$IN/L3/R-corrupt-region-filipenses.mp3" <<'PY'
import sys, random
b = bytearray(open(sys.argv[1], 'rb').read()); r = random.Random(7); o = 3_000_000
b[o:o + 4096] = bytes(r.randrange(256) for _ in range(4096))
open(sys.argv[2], 'wb').write(bytes(b)); print('corrupted 4096 B at', o)
PY
# chapter list for expected values (independent: ffprobe per chapter file)
cat > "$W/chapters.txt" <<'EOF2'
J-mpeg1-44k-stereo-concat:m1a,m1b,m1c
K-mpeg1-44k-stereo-single:m1b
L-mpeg25-8k-mono-concat:m25a,m25b
M-mpeg25-11k-mono-single:m25c
N-mpeg2-24k-mono-concat:m24a,m24b
O-mixed-22k-24k-concat:m22a,m24a
EOF2
chmod 0444 "$IN"/L*/*.mp3; chmod 0555 "$IN"/L1 "$IN"/L2 "$IN"/L3
echo "fixtures: L1 $(ls "$IN/L1" | wc -l), L2 $(ls "$IN/L2" | wc -l), L3 $(ls "$IN/L3" | wc -l)"
