"""NEM-027 E-1A-NI mutation check. Run from the repository root: python3 <this file>
M1..M7 are the historical E-1A-N mutants (M3 gained a cast, because ids became validated numbers).
N* cover PA-NI-01 and the reader integration. Mirrored files are mutated on both platforms, so the
byte-parity test cannot be what kills a mutant. Files are restored after each run."""
import re, subprocess, sys
PN=['services/web/lib/phrase-navigation.ts','services/mobile/src/lib/phrase-navigation.ts']
RN=['services/web/lib/reader-navigation.ts','services/mobile/src/lib/reader-navigation.ts']
PAGE=['services/web/app/(reader)/reader/[id]/page.tsx']
SCREEN=['services/mobile/src/screens/reader/ReaderScreen.tsx']; HOOK=['services/mobile/src/hooks/useAudioPlayer.ts']
PC="base = %s(position);\n      if (base < 0) return { kind: 'no-movement', rule: 'P-C:none-available' };"
M=[
('M1-nonzero-start-required',PN,"s >= 0 && s < e","s > 0 && s < e"),
('M2-step-one',PN,"export const NARRATED_STEP = 2;","export const NARRATED_STEP = 1;"),
('M3-U1-seek-to-zero',PN,"? { kind: 'no-seek', rule: 'U-1:no-seek' }","? { kind: 'target', rule: 'D-1', target: { position: 0, phraseIndex: ids[0] as number, startTime: 0 } }"),
('M4-PC-resolves-backward',PN,PC%'followingOrdinal',PC%'precedingOrdinal'),
('M5-PB-restarts-current',PN,"if (edge === base) return { kind: 'no-movement', rule: 'P-B:no-movement' };",""),
('M6-exception-ignored',PN,"timed && ph.exception !== true","timed"),
('M7-time-order-not-map-order',PN,"order.push(i);","order.push(i); order.sort((a, b) => (starts[a] - starts[b]) || (a - b));"),
('N1-position-substituted-for-missing-id',PN,"(p as NavigablePhrase).index : undefined;","((p as NavigablePhrase).index ?? i) : undefined;"),
('N2-string-id-coerced',PN,"(p as NavigablePhrase).index : undefined;","(typeof (p as NavigablePhrase).index === 'string' ? Number((p as NavigablePhrase).index) : (p as NavigablePhrase).index) : undefined;"),
('N3-fraction-accepted',PN,"typeof id !== 'number' || !Number.isInteger(id)","typeof id !== 'number' || !Number.isFinite(id)"),
('N4-range-unchecked',PN,"else if (id < 0 || id > MAX_PHRASE_INDEX) faults[i] = 'out-of-range';",""),
('N5-duplicates-accepted',PN,"if (counts.get(id as number) !== 1) faults[i] = 'duplicate';\n    else unique.push(i);","unique.push(i);"),
('N6-inversion-flags-one-side',PN,"if (id > lowest) faults[unique[k]] = 'out-of-order';\n    else lowest = id;","lowest = Math.min(lowest, id);"),
('N7-unsafe-landing-skipped',PN,"order.push(i);","if (Number.isInteger(ids[i])) order.push(i);"),
('N8-saved-index-agreement-unchecked',PN," || faults[saved] || ids[saved] !== saved",""),
('N9-invalid-becomes-time-skip',RN,"    case 'no-movement':\n    case 'invalid':\n      return { action: 'none' };","    case 'invalid':\n      return { action: 'skip-time' };\n    case 'no-movement':\n      return { action: 'none' };"),
('N10-unknown-duration-clamps-to-zero',RN,"Number.isFinite(duration) && duration > 0 ? Math.min(duration, wanted) : wanted;","Math.min(duration || 0, wanted);\n  if (!duration) return 0;"),
('N11-text-only-has-controls',RN,"if (mode === 'text-only') return { kind: 'none', backward: false, forward: false };","if (mode === 'text-only') mode = 'hybrid';"),
('N12-web-non-target-seeks-to-zero',PAGE,"if (outcome.kind !== 'target') return false;","if (outcome.kind !== 'target') { seekAndMaybePlay(0, play); return true; }"),
('N13-web-saved-offer-unguarded',PAGE,"{savedPhraseIndex > 0 && canResumeSaved && (","{savedPhraseIndex > 0 && ("),
('N14-web-stale-position',PAGE,"activePhraseForPlayback(phrases, now), direction,","activePhraseIndex, direction,"),
('N15-mobile-pre-narration-highlight',HOOK,"  return idx;\n","  return idx < 0 ? 0 : idx;\n"),
('N16-mobile-highlight-by-canonical-index',SCREEN,"audio.activePhraseIndex === index;","audio.activePhraseIndex === item.index;"),
('N17-mobile-step-writes-progress',SCREEN,"audio.seekToTarget(decision.target);","audio.seekToTarget(decision.target); trackProgress(decision.target.phraseIndex);"),
('N18-mobile-tap-records-audio-target',SCREEN,"if (outcome.kind === 'target') audio.seekToTarget(outcome.target);\n    }\n    // The","if (outcome.kind === 'target') { audio.seekToTarget(outcome.target); trackProgress(outcome.target.phraseIndex); return; }\n    }\n    // The"),
]
alive=0
for name,files,a,b in M:
    keep={f:open(f).read() for f in files}
    out=[]
    try:
        for f,s in keep.items():
            assert s.count(a)==1,(name,f,s.count(a)); open(f,'w').write(s.replace(a,b))
        for svc in ('web','mobile'):
            if not any(f.startswith('services/'+svc) for f in files): continue
            r=subprocess.run(['npx','jest','--maxWorkers=2','navigation|useAudioPlayer'],cwd='services/'+svc,capture_output=True,text=True)
            t=r.stdout+r.stderr; m=re.search(r'^Tests:\s+(.*)$',t,re.M)
            ts='TS-ERROR ' if re.search(r'error.*TS\d+',t) else ''
            killed=r.returncode!=0 and bool(re.search(r'\d+ failed',m.group(1))) and not ts
            out.append(f"{svc}: {'killed' if killed else 'SURVIVED'} ({ts}{m.group(1)})"); alive+=not killed
    finally:
        for f,s in keep.items(): open(f,'w').write(s)
    print(name,'=>','; '.join(out),flush=True)
print(f'Result: {len(M)} mutants; surviving platform runs: {alive}')
