#!/usr/bin/env python3
"""NEM-027 A.1 — compare the diagnostic's CSV output with expected.json.
usage: python3 -I check.py expected.json actual.csv {prod_schema|variant}
Prints one line per map and per mismatching column; exit 1 on any mismatch."""
import csv, json, sys
exp_all = json.load(open(sys.argv[1]))
rows = {r["map_id"]: r for r in csv.DictReader(open(sys.argv[2]))}
mode = sys.argv[3]
expected = {k: dict(v) for k, v in exp_all["prod_schema"].items()}
if mode == "variant":
    for k, v in exp_all["variant_overrides"].items():
        expected.setdefault(k, {}).update(v)
nullable = exp_all["_nullable_defaults"]
ok = True
skip = {"book_id", "map_id", "sync_source"}
for map_id in sorted(set(expected) | set(rows)):
    e, a = expected.get(map_id), rows.get(map_id)
    if e is None or a is None:
        print(f"FAIL {map_id}: {'unexpected row' if e is None else 'row missing'}"); ok = False; continue
    bad = []
    for col, actual in a.items():
        if col in skip: continue
        want = e.get(col, nullable.get(col, "0"))
        if actual != want: bad.append(f"{col}: expected {want!r} actual {actual!r}")
    print(f"{'PASS' if not bad else 'FAIL'} {e['title']} ({map_id[-3:]}) — {len(a) - len(skip)} columns compared")
    for b in bad: print("     ", b)
    ok = ok and not bad
print("RESULT:", "ALL PASS" if ok else "MISMATCH"); sys.exit(0 if ok else 1)
