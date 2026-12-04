#!/usr/bin/env python3
"""NEM-027 C/D-2 — fake decoder for PA-CD-08 failure injection. usage: fake_decoder.py <mode> <n_bytes>
modes: ok | exit3_full | empty | partial_fail | odd | stderr_unknown | stderr_header_missing"""
import sys
mode, n = sys.argv[1], int(sys.argv[2])
data = bytes((i * 37) & 0xFF for i in range(n))
out = sys.stdout.buffer
if mode == 'ok': out.write(data); sys.exit(0)
if mode == 'exit3_full': out.write(data); out.flush(); sys.exit(3)
if mode == 'empty': sys.exit(0)
if mode == 'partial_fail': out.write(data[: n // 3]); out.flush(); sys.stderr.write('decode error: corrupt frame\n'); sys.exit(1)
if mode == 'odd': out.write(data + b'\x01'); sys.exit(0)
if mode == 'stderr_unknown': out.write(data); sys.stderr.write('[mp3float] overread, skip -5 enddists: -3 -3\n'); sys.exit(0)
if mode == 'stderr_header_missing': out.write(data); sys.stderr.write('[mp3float] Header missing\n[aist] Error submitting packet to decoder: Invalid data found when processing input\n'); sys.exit(0)
sys.exit(9)
