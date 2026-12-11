"""NEM-027 E-1A-S1 mutation check. Run from the repository root. Core mutants are applied to both mirrored copies,
so the byte-parity test cannot be what kills them; adapter mutants to their own platform. Files are always restored."""
import re, subprocess
K=['services/web/lib/playback/seek-controller.ts','services/mobile/src/lib/playback/seek-controller.ts']
Q=['services/web/lib/playback/compatibility.ts','services/mobile/src/lib/playback/compatibility.ts']
W=['services/web/lib/playback/web-media-adapter.ts']; X=['services/mobile/src/lib/playback/expo-av-adapter.ts']
M=[
('S01-confirm-without-settle',K,"now - p.settledAt >= SETTLE_S","now - p.settledAt >= 0"),
('S02-confirm-without-own-seeking',K,"if (!p.ownSeekingSeen) return this.trace('seeked_before_own_seeking');",""),
('S03-landing-not-checked',K,"if (!this.consistent(media, p.target, p.issuedAt, !media.paused())) return this.trace('landing_mismatch', media.position());",""),
('S04-observation-confirms-estimate',K,"if (this.pending) this.trace('observation_during_seek');\n          else this.observe(media);","this.observe(media);"),
('S05-unbounded-reissue',K,"if (p.reissues < MAX_REISSUES) {","if (p.reissues < 99) {"),
('S06-unbounded-recovery',K,"if (this.recoveryAttempts > MAX_RECOVERIES) {","if (this.recoveryAttempts > 99) {"),
('S07-restore-resets-recovery-count',K,"if (p.reason !== 'recovery' && p.reason !== 'restore') this.recoveryAttempts = 0;","this.recoveryAttempts = 0;"),
('S08-stale-events-accepted',K,"if (epoch === this.epoch && this.state !== 'DESTROYED') run();","if (this.state !== 'DESTROYED') run();"),
('S09-old-media-not-released',K,"return media?.release();","return undefined;"),
('S10-new-source-does-not-wait',K,"if (released) void released.then(","if (false) void Promise.resolve().then("),
('S11-external-seek-trusted',K,"this.trace('external_seek');\n      this.distrustPosition();","this.trace('external_seek');"),
('S12-jump-trusted',K,"this.trace('unexplained_jump', { from: this.baseline.position, to: position });\n        this.distrustPosition();\n        return;","this.trace('unexplained_jump');"),
('S13-cancel-keeps-trust',K,"this.seekLayer = 'cancelled';\n    this.distrustPosition();","this.seekLayer = 'cancelled';"),
('S14-cancel-without-recovery',K,"if (outcome.kind === 'restore') this.request(outcome.seconds, 'recovery', null);",""),
('S15-distrusted-highlight-kept',K,"this.origin = null;\n    this.highlight = null;\n    this.highlightHeld = false;","this.origin = null;\n    this.highlightHeld = false;"),
('S16-incompatible-intent-kept',K,"return p.phrase === null || mode !== 'hybrid' || this.inTimeline(p.phrase);","return true;"),
('S17-clamp-to-engine-duration',K,"Math.min(Math.max(0, seconds), this.bundle.descriptor.qualifiedDurationSeconds)","Math.min(Math.max(0, seconds), media.duration())"),
('S18-invalid-target-becomes-zero',K,"if (!Number.isFinite(seconds) || (phrase","if (!Number.isFinite(seconds)) seconds = 0;\n    if ((phrase"),
('S19-eligible-while-pending',K,"if (this.pending) blocks.push('seek_pending');",""),
('S20-eligible-while-buffering',K,"if (this.bufferingSince !== null) blocks.push('buffering');",""),
('S21-eligible-when-unverified',K,"if (this.origin === null || this.estimate === null) blocks.push('position_unverified');",""),
('S22-audio-only-moves-reading',K,"this.mode === 'hybrid' && phrase ? ['reading', 'audio'] : ['audio']","phrase ? ['reading', 'audio'] : ['audio']"),
('S23-pre-narration-highlight',K,"let current: NarratedPhrase | null = null;","let current: NarratedPhrase | null = this.timeline[0];"),
('S24-hidden-offset',K,"media.seek(target);\n    this.schedule();","media.seek(target + 0.25);\n    this.schedule();"),
('S25-silent-stall-unnoticed',K,"media.stalled() || this.stuck(media)","media.stalled()"),
('S26-restore-plays-early',K,"if (this.sourceReady && this.pending?.reason !== 'restore') {","if (this.sourceReady) {"),
('S27-saved-position-lost-on-load-error',K,": this.lastLegitimate ?? this.restoring;",": this.lastLegitimate;"),
('S28-late-pause-obeyed',K,"if (!media.paused()) break; // superseded by a later play",""),
('S29-replay-at-end-missing',K,"if (!this.pending && this.atEnd()) this.request(0, 'replay', null);",""),
('S30-burst-rebased',K,"      this.bufferingSince = null;\n      if (this.state === 'STALLED')","      this.bufferingSince = null;\n      this.rebase();\n      if (this.state === 'STALLED')"),
('S31-phrase-from-other-map-accepted',K," || (phrase && this.mode === 'hybrid' && !this.inTimeline(phrase))",""),
('S32-landing-phrase-ignored',K,"this.landingPhrase = p.phrase;",""),
('C01-descriptor-field-ignored',Q,"TEXT_FIELDS.every((k) => a[k] === b[k]) &&","a.bundleId === b.bundleId &&"),
('C02-approval-not-checked',Q,"!registry.approvedDigests.has(registry.digest(canonicalJson(relation)))","false"),
('C03-timeline-not-checked',Q,"saved.descriptor.timelineId !== current.timelineId ||",""),
('C04-range-not-checked',Q,"seconds >= 0 && seconds <= duration","true"),
('W01-release-keeps-source',W,"el.removeAttribute('src');",""),
('W02-release-keeps-listeners',W,"el.removeEventListener(name, listener);",";"),
('W03-session-zero-fallback',W,"d.seekTime ?? NaN","d.seekTime ?? 0"),
('X01-acceptance-is-landing',X,"if (seek?.accepted && (next.isPlaying || !next.isBuffering)) {","if (seek?.accepted) {"),
('X02-silent-death-unnoticed',X,"if (probe === null) probe = setInterval(() => void checkAlive(), PROBE_MS);",""),
('X03-call-is-fatal',X,"          await checkAlive();\n          // Alive","          fail();\n          // Alive"),
('X04-leak-when-released-loading',X,"if (released) return void sound.unloadAsync().catch(() => {});","if (released) return;"),
('X05-interrupted-seek-fatal',X,"if (!isInterruptedSeek(error)) void checkAlive();","fail();"),
('X06-default-tolerance',X,"sound.setPositionAsync(Math.round(seconds * 1000), EXACT)","sound.setPositionAsync(Math.round(seconds * 1000), {} as typeof EXACT)"),
('X07-unload-unbounded',X,"const limit = setTimeout(resolve, UNLOAD_LIMIT_MS);","const limit = setTimeout(() => {}, UNLOAD_LIMIT_MS);"),
('X08-seek-status-dropped',X,"            onStatus(result);\n",""),
]
import sys
alive=[]
if len(sys.argv)>1: M=[m for m in M if m[0][:3] in sys.argv[1:]]
for name,files,a,b in M:
    keep={f:open(f).read() for f in files}; out=[]
    try:
        for f,s in keep.items():
            assert s.count(a)==1,(name,f,s.count(a)); open(f,'w').write(s.replace(a,b))
        for svc in ('web','mobile'):
            if not any(f.startswith('services/'+svc) for f in files): continue
            for _ in range(2):   # a run that crashed without a summary proves nothing: repeat it
                r=subprocess.run(['npx','jest','--maxWorkers=2','playback'],cwd='services/'+svc,capture_output=True,text=True)
                t=r.stdout+r.stderr; m=re.search(r'^Tests:\s+(.*)$',t,re.M)
                if m: break
            n=re.search(r'(\d+) failed',m.group(1)) if m else None
            ts=bool(re.search(r'error.*TS\d+',t))
            out.append(f"{svc}: "+(f"killed ({n.group(1)} failed)" if n and not ts else f"{'TS-ERROR' if ts else 'SURVIVED' if m else 'NO RESULT'}"))
            if not n or ts: alive.append((name,svc))
    finally:
        for f,s in keep.items(): open(f,'w').write(s)
    print(name,'=>','; '.join(out),flush=True)
print(f'Result: {len(M)} mutants; not killed: {alive or "none"}')
