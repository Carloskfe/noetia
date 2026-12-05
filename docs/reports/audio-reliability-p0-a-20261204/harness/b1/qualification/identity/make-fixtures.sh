#!/usr/bin/env bash
# NEM-027 B.1 — synthetic fixtures for prod-readonly-audio-identity.js (local only).
# usage: make-fixtures.sh <out-dir> [<real-local-object.mp3>]
# Chapter files are LibriVox-like: mono 22.05 kHz 64 kb/s libmp3lame, ID3v2 tag + LAME Info frame.
# Objects are built by byte concatenation, exactly as migrate-audio-to-minio.ts does.
set -euo pipefail
OUT="$(mkdir -p "$1" && cd "$1" && pwd)"; REAL="${2:-}"
W="$OUT/.work"; rm -rf "$W"; mkdir -p "$W"
enc() { # name seconds seed rate title
  ffmpeg -nostdin -loglevel error -y -f lavfi -i "anoisesrc=d=$2:c=pink:r=$4:a=0.3:seed=$3" \
    -f lavfi -i "sine=f=$((200 + $3 * 37)):d=$2:r=$4" -filter_complex amix=inputs=2 -ac 1 -ar "$4" \
    -c:a libmp3lame -b:a 64k -metadata title="$5" -id3v2_version 3 "$W/$1.mp3"
}
enc c1 3.1 1 22050 "Chapter 1"; enc c2 5.2 2 22050 "Chapter 2"; enc c3 2.7 3 22050 "Chapter 3"; enc c4 4.4 4 22050 "Chapter 4"
enc d1 3.1 11 22050 "Chapter 1"; enc d2 5.2 12 22050 "Chapter 2"; enc d3 2.7 13 22050 "Chapter 3"; enc d4 4.4 14 22050 "Chapter 4"
enc c5 3.0 5 24000 "Chapter 5 (24 kHz)"
# same audio frames, different tags (stream copy)
ffmpeg -nostdin -loglevel error -y -i "$W/c2.mp3" -c copy -map_metadata -1 -metadata title="Another title, other narrator credit" -metadata artist="X" -id3v2_version 4 "$W/c2b.mp3"
# ID3v1 trailers (stream copy)
for n in 1 2 3 4; do ffmpeg -nostdin -loglevel error -y -i "$W/c$n.mp3" -c copy -write_id3v1 1 -id3v2_version 3 "$W/c${n}v1.mp3"; done
# large ID3v2 (cover art ~300 KB of incompressible bytes)
head -c 300000 /dev/urandom > "$W/cover.bin"
python3 -I - "$W/cover.bin" "$W/cover.png" <<'PY'
import sys, struct, zlib
raw = open(sys.argv[1], 'rb').read()
w = 500; h = len(raw) // (w * 3)
rows = b''.join(b'\x00' + raw[i * w * 3:(i + 1) * w * 3] for i in range(h))
def chunk(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows, 0)) + chunk(b'IEND', b'')
open(sys.argv[2], 'wb').write(png)
PY
ffmpeg -nostdin -loglevel error -y -i "$W/c1.mp3" -i "$W/cover.png" -map 0 -map 1 -c copy -id3v2_version 3 -metadata:s:v comment="Cover (front)" "$W/c1cover.mp3"
cat "$W/c1.mp3" "$W/c2.mp3" "$W/c3.mp3" "$W/c4.mp3" > "$OUT/A-concat.mp3"
cat "$W/c1.mp3" "$W/c2b.mp3" "$W/c3.mp3" "$W/c4.mp3" > "$OUT/B-same-audio-other-tags.mp3"
cat "$W/d1.mp3" "$W/d2.mp3" "$W/d3.mp3" "$W/d4.mp3" > "$OUT/C-other-audio-same-durations.mp3"
cat "$W/c1v1.mp3" "$W/c2v1.mp3" "$W/c3v1.mp3" "$W/c4v1.mp3" > "$OUT/D-id3v1-trailers.mp3"
cat "$W/c1.mp3" "$W/c5.mp3" "$W/c3.mp3" > "$OUT/E-mixed-sample-rates.mp3"
{ cat "$W/c1.mp3"; head -c 517 /dev/urandom | tr '\377' '\000'; cat "$W/c2.mp3"; } > "$OUT/F-junk-between.mp3"
cat "$W/c1cover.mp3" "$W/c2.mp3" > "$OUT/G-large-id3.mp3"
head -c $(( $(stat -c %s "$OUT/A-concat.mp3") - 100 )) "$OUT/A-concat.mp3" > "$OUT/H-truncated-tail.mp3"
cp "$W/c1.mp3" "$OUT/I-single-file.mp3"
if [ -n "$REAL" ]; then cp "$REAL" "$OUT/R-filipenses-localdev.mp3"; fi
# chapter manifest for the expected-value generator
for f in A:c1,c2,c3,c4 B:c1,c2b,c3,c4 C:d1,d2,d3,d4 D:c1v1,c2v1,c3v1,c4v1 E:c1,c5,c3 F:c1,JUNK517,c2 G:c1cover,c2 I:c1; do echo "$f"; done > "$W/manifest.txt"
echo "fixtures: $(ls "$OUT" | grep -c mp3)"
