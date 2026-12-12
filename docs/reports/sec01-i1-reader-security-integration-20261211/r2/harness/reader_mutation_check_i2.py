# SEC-01-I2 copy of docs/reports/nem027-e1a-m1-20261209/r3/harness/mutation_check.py. Only change: the M01 anchor follows the source line SEC-01-I2 changed.
"""NEM-027 E-1A-M1 on the E-1A-UAT-R1 baseline, mutation check: each defect is put into the mobile code, and the reader suites must notice it.
Run from the repository root; optional arguments select ids. Files are always restored."""
import re, subprocess, sys
B='services/mobile/src/'; S=B+'screens/reader/ReaderScreen.tsx'; L=B+'lib/reader-mode.ts'; P=B+'components/AudioPlayerBar.tsx'; T=B+'components/ReadingModeTabs.tsx'; W=B+'components/StartListeningSheet.tsx'; A=B+'lib/playback/expo-av-adapter.ts'; R=B+'lib/playback/reader-playback.ts'
H=B+'lib/playback/use-reader-playback.ts'; V=B+'lib/phrase-navigation.ts'; C=B+'lib/playback/seek-controller.ts'
M=[
('M01-player-while-reading',S,"url: listening && !ended ? audioUrl : null,","url: !ended ? audioUrl : null,"),
('M02-hybrid-without-sync',L,"return book.hasText && book.hasAudio && book.hasSync;","return book.hasText && book.hasAudio;"),
('M03-audio-needs-sync',L,"if (mode === 'audio-only') return book.hasAudio;","if (mode === 'audio-only') return book.hasAudio && book.hasSync;"),
('M04-map-without-times-is-sync',S,"hasSync: navigator.narratedPositions.length > 0,","hasSync: phrases.length > 0,"),
('M05-unavailable-mode-selectable',S,"if (next === mode || !isModeAvailable(next, book)) return;","if (next === mode) return;"),
('M06-mode-change-recreates-player',S,"    mode,\n    rate: speed,","    mode: 'hybrid',\n    rate: speed,"),
('M07-no-question-on-return',S,"if (choices.length > 1) setEntering","if (choices.length > 9) setEntering"),
('M08-question-without-a-choice',S,"if (choices.length > 1) setEntering","if (choices.length > 0) setEntering"),
('M09-heard-place-not-kept',S,"    else if (snapshot.legitimate !== null) heard.current = snapshot.legitimate;\n",""),
('M10-jump-counts-as-heard (I-4)',S,"    else if (snapshot.legitimate !== null) heard.current = snapshot.legitimate;\n","    else heard.current = snapshot.pendingTarget ?? snapshot.estimate;\n"),
('M11-finished-book-offers-to-continue',S,"if (snapshot.state === 'ENDED') heard.current = null;\n    else if","if"),
('M12-resume-silent',S,"      playback.scrub(s.seconds);\n      playback.play();","      playback.scrub(s.seconds);"),
('M13-start-before-ready-lost',S,"    if (snapshot.sourceReady) begin();","    begin();"),
('M15-picking-saves-the-tap',S,"if (mode === 'text-only' && !picking) {","if (mode === 'text-only') {"),
('M16-picking-opens-wrong-mode',S,"if (entering) listen(entering.mode, { target: outcome.target });","if (entering) listen('hybrid', { target: outcome.target });"),
('M17-audio-only-moves-reading',S,"position.streams.includes('reading')) trackProgress","true) trackProgress"),
('M18-automatic-scroll-saves',S,"if (!scrolledByHand.current || !followsReading.current) return;","if (!followsReading.current) return;"),
('M19-scroll-while-listening-saves',S,"followsReading.current = mode === 'text-only' && !entering && !selectionMode;","followsReading.current = true;"),
('M20-first-row-only',S,"viewableItems.some(({ index }) => index !== null && track.current(index));","if (viewableItems[0]?.index != null) track.current(viewableItems[0].index);"),
('M21-far-phrase-not-reached',S,"onScrollToIndexFailed={handleScrollFailed}","onScrollToIndexFailed={() => {}}"),
('M22-endless-scroll-retries',S,"if (s.index !== info.index || s.retries >= MAX_SCROLL_RETRIES) return;","if (s.index !== info.index) return;"),
('M23-returns-to-opening-place',S,"setTimeout(() => scrollToPhrase(activePhraseIndex, 0.3), 300);","setTimeout(() => scrollToPhrase(savedIndex, 0.3), 300);"),
('M24-hidden-text-reachable',S,"accessibilityElementsHidden={mode === 'audio-only'}","accessibilityElementsHidden={false}"),
('M25-selection-in-audio-only',S,"{mode !== 'audio-only' && <TouchableOpacity","{<TouchableOpacity"),
('M26-paused-switch-does-not-show-phrase',S,"followStep.current = next === 'hybrid';","followStep.current = false;"),
('M27-changed-copy-follows-audio',S,"setPhrases(same ? current : copy.map((p) => ({ ...p, startTime: 0, endTime: 0 })));","setPhrases(same ? current : copy);"),
('M28-copy-keeps-old-times',S,"setPhrases(same ? current :","setPhrases(same ? copy :"),
('M29-changed-copy-not-explained',S,"setDownloadOutdated(current !== null && !same);",""),
('M30-text-identity-ignores-words',L,"p.index === c.index && p.text === c.text &&","p.index === c.index &&"),
('M31-audio-book-without-text-refused',S,"else if (url) setMode('audio-only');","else if (url) setError(t.reader.errorUnavailable);"),
('M32-close-without-text',S,"onClose={book.hasText ? stopListening : undefined}","onClose={stopListening}"),
('M33-review-place-hidden-warning',S,"needsReview={readingState === 'unverified'}","needsReview={false}"),
('M34-invalid-place-offered',L,"reading !== 'none' && reading !== 'invalid'","reading !== 'none'"),
('M35-wrong-notice-in-audio-only',S,"(mode === 'hybrid' ? t.reader.positionLost : t.reader.seekFailed)","t.reader.positionLost"),
('M36-blocked-audio-hidden-by-sync-notice',S,"            : snapshot.playBlocked ? t.reader.playBlocked // the one message that asks for something now\n",""),
('M37-unknown-length-as-zero',P,"{duration > 0 ? formatTime(duration) : '--:--'}</Text>\n      </View>","{formatTime(duration)}</Text>\n      </View>"),
('M38-adjust-beyond-the-book',P,"Math.min(duration, Math.max(0, position + delta))","position + delta"),
('M39-mode-not-announced',T,"accessibilityState={{ selected, disabled }}","accessibilityState={{ disabled }}"),
('M40-excerpt-missing',S,"readingExcerpt={excerpt}","readingExcerpt={null}"),
('M41-old-landing-status-trusted',A,".then(() => sound.getStatusAsync()).then(",".then("),
('M42-highlight-while-audio-only',S,"const isActive = mode === 'hybrid' && activePhraseIndex === index;","const isActive = activePhraseIndex === index;"),
('M43-refused-phrase-ends-picking',S,"    if (outcome.kind !== 'target') return; // while picking: keep waiting for another phrase","    if (outcome.kind !== 'target') { setEntering(null); return; }"),
('M44-cancel-while-asking-opens-mode',S,"      setEntering(null);\n      if (next === mode) return;\n    }","      if (next === mode) return;\n    }"),
('R01-scroll-place-bound-to-the-first-map',S,"  track.current = trackReading;\n",""),
('R02-place-of-this-visit-not-bound-to-its-map',S,"place.current = { index: phraseIndex, source: bundle };","place.current = { index: phraseIndex, identity: null };"),
('R03-nearest-phrase-instead-of-the-saved-one',S,"setSavedIndex(textPosition(list, place.current) ?? 0);","setSavedIndex(Math.min(Number(place.current?.index ?? 0), list.length - 1));"),
('R04-place-from-another-map-trusted',R,"place.source === loaded ? 'current' : 'unverified'","place.source ? 'current' : 'unverified'"),
('R05-place-without-identity-trusted',R,"if (place.identity === null) return 'unverified';","if (place.identity === null) return 'verified';"),
('R06-never-opened-book-has-a-place',R,"if (!recorded && (","if (Number(r.id) === -1 && ("),
('R07-another-book-keeps-the-reader',S,"<BookReader key={bookId} bookId","<BookReader bookId"),
('R08-leaving-does-not-send',S,"return session.close;","return undefined;"),
('R09-unverified-place-hidden',L,"reading !== 'none' && reading !== 'invalid'","reading !== 'none' && reading !== 'invalid' && reading !== 'unverified'"),
('T01-unconfirmed-text-not-said',S,"!reached && textPlaceUnconfirmed(phrases, place.current, bundle)","false"),
('T02-said-after-the-user-acted',S,"    setReached(true);\n",""),
('T03-said-beside-the-question',S,"mode === 'text-only' && !entering && !reached","mode === 'text-only' && !reached"),
# E-1A-UAT-R1
('I16-audio-moves-the-reading-place-while-reading',H,"(mode === 'hybrid' ? 'hybrid' : 'audio-only')","'hybrid' as const"),
('N01-play-forgets-the-chosen-start',S,"    if (snapshot.state !== 'PLAYBACK_FAILED' || !begin()) playback.play();","    playback.play();"),
('N02-raw-index-saved (K-1)',S,"const index = navigator.readingIndexAt(position);","const index = phrases[position]?.index ?? null;"),
('N03-reading-needs-a-time (K-1)',V,"return classifyPhrase(p) !== 'structural';","return classifyPhrase(p) === 'narrated';"),
('N04-position-in-place-of-a-text-without-audio (K-1)',V,"while (at < n && kinds[at] === 'structural') at += 1;","while (at < n && kinds[at] !== 'narrated') at += 1;"),
('N05-no-notice (K-2)',S,"            : notice === 'seek-failed' ? t.reader.startFailed\n",""),
('N06-the-start-is-a-place-to-return-to (K-2)',C,"if (this.estimate !== null && !this.unheardStart()) this.lastLegitimate","if (this.estimate !== null) this.lastLegitimate"),
]
def jest():
    for _ in range(2):
        r=subprocess.run(['npx','jest','--maxWorkers=2','playback|reader|Reader|AudioPlayer|StartList|navigation'],cwd='services/mobile',capture_output=True,text=True); t=r.stdout+r.stderr
        m=re.search(r'^Tests:\s+(.*)$',t,re.M)
        if m: return m.group(1),bool(re.search(r'error.*TS\d+',t))
    return None,False
if len(sys.argv)>1: M=[m for m in M if m[0].split('-')[0] in sys.argv[1:]]
for n,f,a,b in M: assert open(f).read().count(a)==1,(n,open(f).read().count(a))
base,_=jest()
if not base or 'failed' in base: sys.exit(f'the unmodified code does not pass ({base}): a kill would prove nothing')
alive=[]
for n,f,a,b in M:
    keep=open(f).read()
    try:
        open(f,'w').write(keep.replace(a,b)); res,ts=jest(); k=re.search(r'(\d+) failed',res or '')
        out=f'killed ({k.group(1)})' if k and not ts else 'TS-ERROR' if ts else 'SURVIVED' if res else 'NO RESULT'
        if not k or ts: alive.append(n)
    finally: open(f,'w').write(keep)
    print(n,'=>',out,flush=True)
print(f'Result: {len(M)} mutants; not killed: {alive or "none"}')
