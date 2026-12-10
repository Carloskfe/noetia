"""NEM-027 E-1A-I1 mutation check: the E-1A-S1 defects on the integrated controller (S*, C*, W*, X*; patterns updated where
the code moved) and new defects in the integration (I*). Run from the repository root; optional arguments select ids.
Mirrored files are mutated on both platforms, so byte parity cannot be what kills a mutant. Files are always restored."""
import re, subprocess, sys
G=['services/web/lib/playback/reader-playback.ts','services/mobile/src/lib/playback/reader-playback.ts']
U=['services/web/lib/playback/use-reader-playback.ts','services/mobile/src/lib/playback/use-reader-playback.ts']
P=['services/web/app/(reader)/reader/[id]/page.tsx']; T=['services/mobile/src/screens/reader/ReaderScreen.tsx']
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
('S14-cancel-without-recovery',K,"this.returnToLegitimate();\n    this.changed();\n    return 'cancelled';","this.changed();\n    return 'cancelled';"),
('S16-incompatible-intent-kept',K,"return p.phrase === null || mode !== 'hybrid' || this.inTimeline(p.phrase);","return true;"),
('S18-invalid-target-becomes-zero',K,"if (!Number.isFinite(seconds) || (phrase","if (!Number.isFinite(seconds)) seconds = 0;\n    if ((phrase"),
('S19-eligible-while-pending',K,"if (this.pending) blocks.push('seek_pending');",""),
('S21-eligible-when-unverified',K,"if (this.origin === null || this.estimate === null) blocks.push('position_unverified');",""),
('S22-audio-only-moves-reading',K,"this.mode === 'hybrid' && phrase ? ['reading', 'audio'] : ['audio']","phrase ? ['reading', 'audio'] : ['audio']"),
('S23-pre-narration-highlight',K,"let current: NarratedPhrase | null = null;","let current: NarratedPhrase | null = (this.timeline ?? [])[0] ?? null;"),
('S24-hidden-offset',K,"media.seek(target);\n    this.schedule();","media.seek(target + 0.25);\n    this.schedule();"),
('S26-restore-plays-early',K,"if (this.sourceReady && this.pending?.reason !== 'restore') {","if (this.sourceReady) {"),
('S28-late-pause-obeyed',K,"if (!media.paused()) break; // superseded by a later play",""),
('S31-phrase-from-other-map-accepted',K," || (phrase && this.mode === 'hybrid' && !this.inTimeline(phrase))",""),
('C01-descriptor-field-ignored',Q,"TEXT_FIELDS.every((k) => a[k] === b[k]) &&","a.bundleId === b.bundleId &&"),
('C02-approval-not-checked',Q,"!registry.approvedDigests.has(registry.digest(canonicalJson(relation)))","false"),
('C03-timeline-not-checked',Q,"from.timelineId !== current.timelineId ||",""),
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

('S15-distrusted-highlight-kept',K,"this.origin = null;\n    this.highlight = null;\n    this.highlightHeld = false;","this.origin = null;\n    this.highlightHeld = false;"),
('S17-clamp-to-engine-duration',K,"if (this.bundle.descriptor) return this.bundle.descriptor.qualifiedDurationSeconds;","if (this.bundle.descriptor) return this.media?.duration() ?? null;"),
('S20-eligible-while-buffering',K,"if (this.bufferingSince !== null) blocks.push('buffering');",""),
('S27-saved-position-lost-on-load-error',K,"seconds === null ? this.restoring :","seconds === null ? (null as Restore | null) :"),
('S29-replay-at-end-missing',K,"if (!this.pending && this.atEnd()) this.request(0, 'replay', null);",""),
('S30-burst-rebased',K,"      this.bufferingSince = null;\n      if (this.state === 'STALLED')","      this.bufferingSince = null;\n      this.rebase();\n      if (this.state === 'STALLED')"),
('S32-landing-phrase-ignored',K,"this.landingPhrase = p.phrase;",""),
('I01-engine-claim-believed (WebKit)',K,"const stalled = this.stuck(media);","const stalled = media.stalled();"),
('I02-claim-of-data-believed (Firefox)',K,"(media.stalled() ? STUCK_WITHOUT_DATA_S : STUCK_S)","(media.stalled() ? STUCK_WITHOUT_DATA_S : Infinity)"),
('I03-failed-seek-does-not-return',K,"      // Q-S1-3: go back by ourselves. UX-1 keeps the legitimate highlight meanwhile.\n      this.returnToLegitimate();","      this.losePosition();"),
('I04-return-is-unbounded',K,"if (p.reason === 'recovery' || p.reason === 'restore') {","if (p.reason === 'restore') {"),
('I05-unearned-start-counts-as-progress',K,"this.trust(p.earned ? 'confirmed_seek' : 'natural_start', media.position());","this.trust('confirmed_seek', media.position());"),
('I06-lost-position-not-reported',K,"synchronization: !this.timeline || this.positionLost","synchronization: !this.timeline"),
('I07-landing-without-data-offered',K,"if (!media.stalled()) this.offer('confirmed');","this.offer('confirmed');"),
('I08-play-past-a-wrong-length-restarts',K,"Math.abs((this.media?.position() ?? 0) - end) <= END_S","(this.media?.position() ?? 0) >= end - END_S"),
('I09-unsafe-identity-saved',K,"const phrase = this.highlight?.phraseIndex == null ? null : this.highlight;","const phrase = this.highlight;"),
('I10-steps-ignore-the-request-in-flight (SC-2)',G,"return snapshot.logicalPhrase?.position ?? -1;","return snapshot.highlight?.position ?? -1;"),
('I11-degraded-keeps-phrase-steps',G,"mode === 'hybrid' && snapshot.synchronization === 'unavailable' ? 'audio-only' : mode","mode"),
('I12-changed-map-trusted',G,"return changed <= saved ? 'ready' : 'review';","return 'ready';"),
('I13-refused-target-still-plays',U,"      return; // refused for another reason: nothing moves, and nothing starts playing elsewhere","      if (play) c.play();\n      return;"),
('I14-choice-before-ready-forgotten',U,"if (result.reason === 'not_ready') waiting.current = { target, play };",""),
('I15-player-not-destroyed',U,"      c.destroy();\n",""),
('I16-text-only-audio-moves-reading',U,"(mode === 'hybrid' ? 'hybrid' : 'audio-only')","'hybrid' as const"),
('I17-web-saves-without-reading-stream',P,"if (position.phraseIndex === null || !position.streams.includes('reading')) return;","if (position.phraseIndex === null) return;"),
('I18-web-opening-saves',P,"      if (!readerActedRef.current) return;\n",""),
('I19-web-save-postponed-for-ever',P,"const timer = listenedRef.current?.timer ?? setTimeout(flushListened, 2000);","if (listenedRef.current) clearTimeout(listenedRef.current.timer);\n    const timer = setTimeout(flushListened, 2000);"),
('I20-web-place-lost-on-close',P,"    window.addEventListener('pagehide', flushListened);\n",""),
('I21-web-resume-from-loading-place',P,"    setPlace({ index: phraseIndex, savedAt: 'this-visit' });\n",""),
('I22-mobile-plays-the-storage-key',T,"book?.audioStreamUrl ?? book?.audioFileUrl ?? null","(book as any)?.audioStreamKey ?? null"),
('I23-mobile-tap-saves-the-request',T,"    setNeedsReview(false);\n    playback.goTo(outcome.target, false);\n  }, [audioMode, playback","    setNeedsReview(false);\n    trackProgress(item.index);\n    playback.goTo(outcome.target, false);\n  }, [audioMode, playback"),
('I24-mobile-accepted-place-stays-queued',T,"(write === latestWrite.current ? markProgressSynced(bookId) : undefined)","undefined"),
('I25-mobile-old-answer-marks-newer',T,"(write === latestWrite.current ? markProgressSynced(bookId) : undefined)","markProgressSynced(bookId)"),
('I26-mobile-follows-a-place-from-another-map',T,"if (saved === 'ready' && outcome.kind === 'target')","if (outcome.kind === 'target')"),
('I27-mobile-highlight-by-canonical-index',T,"activePhraseIndex === index;","activePhraseIndex === item.index;"),
]

def jest(svc):
    for _ in range(2):      # a run without a summary proves nothing: repeat it
        r=subprocess.run(['npx','jest','--maxWorkers=2','playback|reader|Reader'],cwd='services/'+svc,capture_output=True,text=True); t=r.stdout+r.stderr
        m=re.search(r'^Tests:\s+(.*)$',t,re.M)
        if m: return m.group(1),bool(re.search(r'error.*TS\d+',t))
    return None,False
if len(sys.argv)>1: M=[m for m in M if m[0].split('-')[0] in sys.argv[1:]]
for svc in ('web','mobile'):
    base,_=jest(svc)
    if not base or 'failed' in base: sys.exit(f'{svc}: the unmodified code does not pass ({base}): a kill would prove nothing')
alive=[]
for name,files,a,b in M:
    keep={f:open(f).read() for f in files}; out=[]
    try:
        for f,s in keep.items():
            assert s.count(a)==1,(name,f,s.count(a)); open(f,'w').write(s.replace(a,b))
        for svc in ('web','mobile'):
            if not any(f.startswith('services/'+svc) for f in files): continue
            res,ts=jest(svc); n=re.search(r'(\d+) failed',res or '')
            out.append(f"{svc}: "+(f"killed ({n.group(1)})" if n and not ts else 'TS-ERROR' if ts else 'SURVIVED' if res else 'NO RESULT'))
            if not n or ts: alive.append((name,svc))
    finally:
        for f,s in keep.items(): open(f,'w').write(s)
    print(name,'=>','; '.join(out),flush=True)
print(f'Result: {len(M)} mutants; not killed: {alive or "none"}')
