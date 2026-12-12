# SEC-01-I2 copy of docs/reports/nem027-e1a-uat-20261210/r1/harness/mutation_check.py: mobile side only (as in SEC-01-I1); patterns unchanged.
"""NEM-027 E-1A-UAT-R1 mutation check: the cases of E-1A-R2 whose files changed, and KA* (K-1), KB* (K-2, I-4), KC* (hook and page). E-1A-R2: the E-1A-I1-R1 inventory (patterns updated where code moved), plus A* (accounts) and D* (approved decisions). Cases whose code R1 replaced are marked (R1). Original: the E-1A-S1 defects on the integrated controller (S*, C*, W*, X*; patterns updated where
the code moved) and new defects in the integration (I*). Run from the repository root; optional arguments select ids.
Mirrored files are mutated on both platforms, so byte parity cannot be what kills a mutant. Files are always restored."""
import os, re, signal, subprocess, sys
# A fifth element names the platform whose behaviour the case is about; the mirrored file is changed on both.
G=['services/web/lib/playback/reader-playback.ts','services/mobile/src/lib/playback/reader-playback.ts']
U=['services/web/lib/playback/use-reader-playback.ts','services/mobile/src/lib/playback/use-reader-playback.ts']
P=['services/web/app/(reader)/reader/[id]/page.tsx']; T=['services/mobile/src/screens/reader/ReaderScreen.tsx']
WR=['services/web/lib/progress-writer.ts','services/mobile/src/lib/progress-writer.ts']; Y=['services/mobile/src/offline/progress-sync.ts']; Z=['services/mobile/src/offline/progress-storage.ts']
AC=['services/web/lib/account.ts','services/mobile/src/lib/account.ts']; TS=['services/mobile/src/auth/token-storage.ts']; CL=['services/mobile/src/api/client.ts']; AP=['services/web/lib/api.ts']; YW=['services/web/lib/progress-sync.ts']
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
('S14-cancel-without-recovery',K,"if (this.lastLegitimate !== null) this.request(this.lastLegitimate, 'recovery', null);\n    else this.silence();",""),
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
('I03-failed-seek-does-not-return',K,"      this.request(this.lastLegitimate, 'recovery', null);\n    } else {","      this.losePosition();\n    } else {"),
('I04-return-is-unbounded',K,"if (p.reason === 'recovery') this.losePosition();","if (p.reason === 'recovery') this.request(p.target, 'recovery', null);"),
('I06-lost-position-not-reported',K,"synchronization: !this.timeline || this.positionLost","synchronization: !this.timeline"),
('I07-landing-without-data-offered',K,"if (!media.stalled()) this.offer('confirmed');","this.offer('confirmed');"),
('I08-play-past-a-wrong-length-restarts',K,"Math.abs((this.media?.position() ?? 0) - end) <= END_S","(this.media?.position() ?? 0) >= end - END_S"),
('I09-unsafe-identity-saved',K,"const phrase = this.highlight?.phraseIndex == null ? null : this.highlight;","const phrase = this.highlight;"),
('I10-steps-ignore-the-request-in-flight (SC-2)',G,"return snapshot.logicalPhrase?.position ?? -1;","return snapshot.highlight?.position ?? -1;"),
('I11-degraded-keeps-phrase-steps',G,"mode === 'hybrid' && snapshot.synchronization === 'unavailable' ? 'audio-only' : mode","mode"),
('I13-refused-target-still-plays',U,"      return; // refused for another reason: nothing moves, and nothing starts playing elsewhere","      if (play) c.play();\n      return;"),
('I14-choice-before-ready-forgotten',U,"if (result.reason === 'not_ready') waiting.current = { target, play };",""),
('I15-player-not-destroyed',U,"      c.destroy();\n",""),
('I16-text-only-audio-moves-reading',U,"(mode === 'hybrid' ? 'hybrid' : 'audio-only')","'hybrid' as const"),
('I17-web-saves-without-reading-stream (R1)',P,"position.phraseIndex !== null && position.streams.includes('reading')","position.phraseIndex !== null"),
('I22-mobile-plays-the-storage-key',T,"book?.audioStreamUrl ?? book?.audioFileUrl ?? null","(book as any)?.audioStreamKey ?? null"),
('I27-mobile-highlight-by-canonical-index',T,"activePhraseIndex === index;","activePhraseIndex === item.index;"),
('I12-changed-map-trusted (R1)',G,"return place.source === loaded ? 'current' : 'unverified';","return 'current';"),
('I18-web-opening-saves (R1)',P,"if (!readerActedRef.current) return;\n      timer","timer"),
('I19-save-postponed-for-ever (R1)',WR,"else this.timer ??= setTimeout(","else if (this.stopTimer(), true) this.timer = setTimeout("),
('I20-web-place-lost-on-close (R1)',P,"    window.addEventListener('pagehide', leave);\n",""),
('I21-web-resume-from-loading-place (R1)',P,"if (progressRef.current?.record(phraseIndex, delayMs)) setPlace({ index: phraseIndex, source: bundle });","progressRef.current?.record(phraseIndex, delayMs);"),
('I23-mobile-tap-saves-the-request (R1)',T,"    setPlaceToCheck(null);\n    playback.goTo(outcome.target, false);\n  }, [audioMode, playback","    setPlaceToCheck(null);\n    trackProgress(item.index);\n    playback.goTo(outcome.target, false);\n  }, [audioMode, playback"),
('I24-mobile-accepted-place-stays-queued (R1)',Y,"        markProgressSynced({ account, bookId, intentId: id }).catch(() => {});\n",""),
('I25-stale-acknowledgement (R1)',Z,"    if (stored && stored.intentId !== intentId) return;\n",""),
('I26-automatic-unverified-restore-mobile (R1)',T,"if (standing === 'unverified') setPlaceToCheck(outcome.target);\n    else if","if"),
('R01-dates-make-it-trusted',G,"  return { index: r.phraseIndex, identity: null };","  return r.updatedAt ? ({ index: r.phraseIndex, trusted: true } as any) : { index: r.phraseIndex, identity: null };"),
('R02-automatic-unverified-restore-web',P,"  const placeUnverified = placeStanding === 'unverified';","  const placeUnverified = placeStanding === 'unverified';\n  useEffect(() => { if (placeUnverified) goTo(placeOutcome, false); });"),
('R03-unverified-shown-as-certain-web',P,"  const placeUnverified = placeStanding === 'unverified';","  const placeUnverified = false;"),
('R04-play-does-not-wait-web',P,"const asking = showPlayConfirm || showAudioTutorial || tapToSyncActive;","const asking = false as boolean;"),
('R05-play-does-not-wait-mobile',T,"isLoaded={!placeToCheck && (snapshot","isLoaded={(snapshot"),
('R06-phrase-not-quoted-web',P,"{phrases[placeTarget].text}",""),
('R07-bare-zero-is-a-place',G,"  if (!recorded && (r.phraseIndex === 0 || r.phraseIndex === undefined || r.phraseIndex === null)) return null;\n",""),
('R08-phrase-zero-is-nothing',G,"  const recorded = Boolean(r.id) || Boolean(r.updatedAt);","  const recorded = r.phraseIndex !== 0 && (Boolean(r.id) || Boolean(r.updatedAt));"),
('R09-nearest-phrase-opened',G,"phrases[index]?.index === index ? index : null;","phrases.length > 0 ? Math.min(index, phrases.length - 1) : null;"),
('R10-other-identity-accepted',G,"  return hasIdentityOf(place.identity, loaded) ? 'verified' : 'invalid';","  return 'verified';"),
('R11-no-2x-button',['services/web/lib/reader-preferences.ts'],"[0.75, 1, 1.25, 1.5, 2]","[0.75, 1, 1.25, 1.5]"),
('R12-chosen-speed-not-marked',['services/web/components/SpeedSelector.tsx'],"aria-pressed={speed === s}","aria-pressed={false}"),
('R13-two-requests-at-once',WR,"    if (this.underWay.size > 0) return;\n",""),
('R14-stale-ack-covers-newer',WR,"    this.confirmed = entry.order;","    this.confirmed = this.order;"),
('R15-stored-position-replaces-newer',WR,"if (!this.latest) this.latest = { ...intent","this.latest = { ...intent"),
('R16-furthest-wins',WR,"    this.latest = { id: newId(), phraseIndex,","    if (this.latest && this.latest.phraseIndex > phraseIndex) return;\n    this.latest = { id: newId(), phraseIndex,"),
('R17-failed-position-forgotten',WR,"      () => finish(this.latest !== entry), // a failed","      () => { this.confirmed = Math.max(this.confirmed, entry.order); finish(this.latest !== entry); }, // a failed"),
('R18-failed-position-loops',WR,"      () => finish(this.latest !== entry), // a failed","      () => finish(true), // a failed"),
('R19-hung-request-blocks',WR,"setTimeout(() => finish(this.latest !== entry), SEND_LIMIT_MS)","setTimeout(() => {}, SEND_LIMIT_MS)"),
('R20-late-old-request-not-repaired',WR,"      this.confirmed = latest.order - 1;\n",""),
('R21-closing-waits-for-its-turn',WR,"    if (this.unsent() && !this.underWay.has(this.latest as Entry)) this.start(this.latest as Entry);","    void this.flush();"),
('R22-web-other-account-written',['services/web/lib/progress-sync.ts'],"        if (currentAccount() !== account) throw new Error('account changed');\n",""),
('R23-web-renewed-token-of-other',['services/web/lib/api.ts'],"  if (account !== undefined && accountOf(token) !== account) throw new Error('account changed');\n",""),
('R24-mobile-other-account-written',['services/mobile/src/api/client.ts'],"  if (account !== undefined && accountOf(token) !== account) throw new Error('account changed');\n",""),
('R25-queue-shared-by-accounts',Z,"const unsyncedKey = (account: string) => `noetia_unsynced_progress_${account}`;","const unsyncedKey = (_account: string) => 'noetia_unsynced_progress';"),
('R26-sent-position-replayed',Z,"if (p && !p.synced && p.account === account) results.push(p);","if (p && p.account === account) results.push(p);"),
('R27-storage-changes-overlap',Z,"  const result = turn.then(run);","  const result = run();"),
('R28-sent-before-stored',Y,"        await stored;\n",""),
('R29-replay-runs-twice',['services/mobile/src/offline/sync.ts'],"  running ??= replay(client)","  running = replay(client)"),
('R30-left-web-reader-still-records',['services/web/lib/progress-sync.ts'],"      open = false;\n",""),
('R31-left-mobile-reader-still-records',Y,"      open = false;\n",""),
('R32-book-change-keeps-reader',P,"<BookReader key={id} bookId={id} />","<BookReader bookId={id} />"),
('R33-mobile-book-change-keeps-reader',T,"<BookReader key={bookId} ","<BookReader "),
('R34-new-layout-counts-as-reading',P,"    readerActedRef.current = false;\n",""),
('R35-buttons-count-as-reading',P,"if (!around) readerActedRef","readerActedRef"),
('R36-outgoing-page-reported',['services/web/components/PagedReader.tsx'],"(contentRef.current?.getBoundingClientRect().left ?? 0)","(20 - pageRef.current * (pageWidthRef.current + GAP))"),
('R37-page-drift',['services/web/components/PagedReader.tsx']," - (isFramed ? 2 : 0)",""),
('R39-controller-claims-reading-in-audio-only',K,"this.mode === 'hybrid' && phrase ? ['reading', 'audio'] : ['audio']","phrase ? ['reading', 'audio'] : ['audio']"),
('A01-any-subject-is-an-account',AC,"typeof sub === 'string' && ACCOUNT_ID.test(sub) ? sub : null","typeof sub === 'string' ? sub : null"),
('A02-unreadable-token-gets-a-name',AC,"  } catch {\n    return null;","  } catch {\n    return `token-${token.length}`;"),
('A03-mobile-replaced-reader-records',Y,"if (!open || !mine()) return;","if (!open) return;"),
('A04-mobile-owner-read-after-the-change',Y,"(mine() ? accountOf(token) : null)","accountOf(token)"),
('A05-unowned-position-dropped',Y,"        else keepUnresolvedProgress({ readerId, bookId, phraseIndex, updatedAt: Date.now() }).catch(() => {});\n",""),
('A06-sign-out-unnoticed',TS,"export async function clearToken(): Promise<void> {\n  generation += 1;","export async function clearToken(): Promise<void> {"),
('A07-renewal-taken-for-a-change',TS,"if (before === null || accountOf(token) !== before) generation","if (before !== undefined) generation"),
('A08-replacement-unnoticed',TS,"if (before === null || accountOf(token) !== before) generation","if (before === null) generation"),
('A09-web-late-renewal-restores-old-session',AP,"if (now !== before) return","if (now === undefined) return"),
('A10-web-renewal-for-somebody-else',AP,"        if (owner !== null && accountOf(d.accessToken) !== owner) return false;\n",""),
('A11-mobile-late-renewal-restores-old-session',CL,"      if ((await getRefreshToken()) !== refreshToken) return false;\n",""),
('A12-mobile-renewal-for-somebody-else',CL,"      if (owner !== null && accountOf(data.accessToken) !== owner) return false;\n",""),
('A13-web-replaced-reader-records',YW,"if (!open || currentAccount() !== account) return false;","if (!open) return false;"),
('A14-entry-of-another-account-sent',Z," && p.account === account",""),
('A15-unowned-positions-pile-up',Z,"...kept.filter((e) => e.readerId !== entry.readerId), entry","...kept, entry"),
('A16-web-other-account-after-replacement-trusted',AP,"(owner !== null && accountOf(now) === owner)","owner !== null"),
('D01-reading-does-not-pause',U,"const silent = mode === 'text-only' || options.hold === true;","const silent = options.hold === true;",('web',)),
('D02-plays-while-asking',U,"mode === 'text-only' || options.hold === true;","mode === 'text-only';",('web',)),
('D03-earlier-choice-survives-reading',U,"if (mode === 'text-only') waiting.current = null;","",('web',)),
('D05-media-key-seeks-while-reading',U,"(silentNow.current ? refused : c.requestTime(...a))","c.requestTime(...a)",('web',)),
('D06-media-key-skips-while-reading',U,"(silentNow.current ? refused : c.skipTime(...a))","c.skipTime(...a)",('web',)),
('D09-finished-book-offers-to-continue',P,"if (snapshot.state === 'ENDED') heardRef.current = null;","if (snapshot.state === 'ENDED') return;"),
('D10-continues-from-the-phrase-start',P,"    if (snapshot.state !== 'ENDED' && snapshot.legitimate !== null) heardRef.current = snapshot.legitimate;\n",""),
('D11-needless-seek-on-continue',P,"if (heard !== null && !there)","if (heard !== null)"),
('D12-continues-from-wherever-the-player-is',P,"if (heard !== null && !there)","if (heard !== null && there)"),
('D13-does-not-ask',P,"    else setShowPlayConfirm(true);\n  }, []);","  }, []);"),
('D14-tap-while-reading-moves-audio',P,"    if (mode === 'reading') {\n      // The reader is here.","    if (mode === ('x' as ReaderView)) {\n      // The reader is here."),
('D15-highlight-while-reading',P,"mode === 'reading' ? -1 : narratedIndex","narratedIndex"),
('D16-unconfirmed-text-not-said',P,"mode === 'reading' && textPlaceUnconfirmed(phrases, place, bundle)","false"),
('D17-said-at-the-beginning-too',G,"(textPosition(phrases, place) ?? 0) > 0","(textPosition(phrases, place) ?? 0) >= 0"),
('E01-silent-resume-unnoticed (WebKit)',W,"      if (type === 'observed') noticeMovement();\n",""),
('E02-a-jump-counts-as-movement',W,"if (type === 'paused' || type === 'ended' || type === 'seeking') last = null;","if (type === 'paused' || type === 'ended') last = null;"),
('D18-context-menu-moves-audio',P,"if (mode !== 'reading' && !asking) goTo","goTo"),
]

CHANGED=set(['services/mobile/src/lib/phrase-navigation.ts', 'services/mobile/src/lib/playback/contracts.ts', 'services/mobile/src/lib/playback/reader-playback.ts', 'services/mobile/src/lib/playback/seek-controller.ts', 'services/mobile/src/lib/playback/use-reader-playback.ts', 'services/mobile/src/screens/reader/ReaderScreen.tsx', 'services/web/app/(reader)/reader/[id]/page.tsx', 'services/web/components/PagedReader.tsx', 'services/web/lib/phrase-navigation.ts', 'services/web/lib/playback/contracts.ts', 'services/web/lib/playback/reader-playback.ts', 'services/web/lib/playback/seek-controller.ts', 'services/web/lib/playback/use-reader-playback.ts', 'services/web/lib/reader-utils.ts'])
NV=['services/web/lib/phrase-navigation.ts','services/mobile/src/lib/phrase-navigation.ts']; RU=['services/web/lib/reader-utils.ts']; PG=['services/web/components/PagedReader.tsx']
M=[m for m in M if set(m[1])&CHANGED]+[
# the original defects
('KA01-reading-needs-a-time (K-1)',NV,"return classifyPhrase(p) !== 'structural';","return classifyPhrase(p) === 'narrated';",('web',)),
('KA02-scrolling-needs-a-time (K-1)',RU,"if (!eligible(i)) continue;","if (phrases[i].endTime <= phrases[i].startTime) continue;"),
('KA03-pages-need-a-time (K-1)',PG,"if (!(canBePlace ? canBePlace(i) : isReadable(phrases[i]))) continue;","if (phrases[i].endTime <= phrases[i].startTime) continue;"),
('KB01-the-start-is-a-place-to-return-to (K-2)',K,"if (this.estimate !== null && !this.unheardStart()) this.lastLegitimate","if (this.estimate !== null) this.lastLegitimate"),
('KC01-a-jump-survives-reading (I-4)',U,"if (mode === 'text-only') controller.current?.suspend(); // whatever was on its way is void (I-4)\n","",('web',)),
('KC02-the-jump-counts-as-heard (I-4)',P,"snapshot.legitimate !== null) heardRef.current = snapshot.legitimate","snapshot.estimate !== null) heardRef.current = snapshot.pendingTarget ?? snapshot.estimate"),
# around them
('KA04-position-instead-of-identity',NV,"return at < n && !faults[at] ? (ids[at] as number) : null;","return at < n ? (faults[at] ? at : (ids[at] as number)) : null;"),
('KA05-unsafe-identity-sent',NV,"return at < n && !faults[at] ? (ids[at] as number) : null;","return at < n ? (ids[at] as number) : null;"),
('KA06-heading-is-a-place',NV,"    while (at < n && kinds[at] === 'structural') at += 1;\n",""),
('KA07-tap-sends-the-raw-index',P,"      saveReadingAt(idx);\n","      saveReadingPlace(phrases[idx].index, 1500);\n"),
('KA08-a-new-layout-counts-as-a-turned-page',P,"if (mode === 'reading' && turned) saveReadingAt(position);","if (mode === 'reading') saveReadingAt(position);"),
('KA09-a-larger-font-counts-as-reading',P,"  }, [mode, fontSize, readingLayout]);","  }, [mode]);"),
('KA10-turned-is-never-forgotten',PG,"      turnedRef.current = false;\n",""),
('KA11-a-press-at-the-end-counts-later',PG,"    if (next === pageRef.current) return; // nothing to turn to\n",""),
('KA12-second-press-lost',PG,"    pageRef.current = next; // a second press may come before the next render\n",""),
('KA13-scrolling-offers-what-cannot-be-saved',P,"        undefined,\n        canBePlace,\n",""),
('KB02-failed-start-goes-on-playing',K,"      this.silence();\n      this.losePosition();","      this.losePosition();"),
('KB03-failed-place-forgotten',K,"      this.failedRequest = { seconds: p.target, reason: p.reason, phrase: p.phrase };\n",""),
('KB04-play-goes-on-from-the-engine',K,"    if (failed) return this.request(failed.seconds, failed.reason === 'restore' ? 'time' : failed.reason, failed.phrase).accepted;\n","    if (failed) return true;\n"),
('KB05-highlight-before-anything-is-heard',K," || this.estimate === null || this.unheardStart()) {"," || this.estimate === null) {"),
('KB06-suspend-keeps-the-jump',K,"    if (this.pending) this.cancelPending(this.pending);\n    else if (this.origin === null","    if (this.origin === null"),
('KB07-suspend-keeps-what-is-being-opened',K,"    if (this.restoring?.kind === 'session') this.restoring = back;\n",""),
('KB08-suspend-keeps-what-failed',K,"    if (this.failedAt) this.failedAt = back;\n",""),
('KB09-reopening-ignores-the-change',K,"this.open(url, bundle, this.restoring))","this.open(url, bundle, target))"),
('KB10-source-error-forgets-the-failed-place',K,"this.pending.target : this.failedRequest?.seconds ?? null;","this.pending.target : null;"),
('KB11-play-after-a-cancelled-jump-goes-on-there',K,"    if (this.seekLayer !== 'cancelled') return true; // lost","    if (this.seekLayer !== 'cancelled' || this.requests > 0) return true; // lost"),
('KB12-steps-count-from-the-engine',K,"this.pending?.target ?? this.failedRequest?.seconds ?? this.media","this.pending?.target ?? this.media"),
('KB13-older-place-wins-over-the-request',K,"intent ?? (this.restoring ? null : this.lastLegitimate);","intent ?? this.lastLegitimate;"),
('KB14-saved-reference-lost',K,"      if (this.unconfirmedReference) this.historicalReference = this.unconfirmedReference;\n",""),
('KB15-saved-reference-lost-on-replacement',K,"this.reference(this.lastLegitimate) ?? this.unconfirmedReference : null;","this.reference(this.lastLegitimate) : null;"),
('KB16-suspend-goes-on-playing',K,"    this.silence();\n    this.changed();\n  }\n\n  private cancelPending","    this.changed();\n  }\n\n  private cancelPending"),
('KB17-another-place-after-giving-up-ignored',K,"this.reopen(seconds === null ? this.failedAt : { kind: 'session', seconds });","this.reopen(this.failedAt);"),
('KB18-no-notice',G,"  if (snapshot.retryTarget !== null) return 'seek-failed';\n",""),
('KB19-lost-after-reading',K,"    this.positionLost = false;\n    if (this.pending) this.cancelPending","    if (this.pending) this.cancelPending"),
('KC03-choice-after-giving-up-ignored',U,"      if (result.reason === 'playback_failed') c.retry(target.startTime, play);\n","",('web',)),
('KC04-time-after-giving-up-ignored',U,"        if (result && !result.accepted && result.reason === 'playback_failed') c?.retry(seconds, false);\n","",('web',)),
('KC05-beginning-after-giving-up-ignored',U,"        if (s.state === 'PLAYBACK_FAILED') return void c.retry(0, true);\n","",('web',)),
('KC06-play-forgets-the-chosen-place',U,"c.retry(chosen ? chosen.target.startTime : null);","c.retry(null);",('web',)),
]

def jest(svc):
    for _ in range(2):      # a run without a summary proves nothing: repeat it
        # A defect may loop for ever: a run far beyond the normal time counts as noticed.
        p=subprocess.Popen(['npx','jest','--maxWorkers=2','playback|reader|Reader|navigation|progress|offline|lib'],cwd='services/'+svc,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,start_new_session=True)
        try: t=p.communicate(timeout=180)[0]
        except subprocess.TimeoutExpired:
            os.killpg(p.pid,signal.SIGKILL); p.communicate(); return '1 failed (endless loop)',False
        m=re.search(r'^Tests:\s+(.*)$',t,re.M)
        if m: return m.group(1),bool(re.search(r'error.*TS\d+',t))
    return None,False
if len(sys.argv)>1: M=[m for m in M if m[0].split('-')[0] in sys.argv[1:]]
for svc in ('mobile',):
    base,_=jest(svc)
    if not base or 'failed' in base: sys.exit(f'{svc}: the unmodified code does not pass ({base}): a kill would prove nothing')
alive=[]
for name,files,a,b,*only in M:
    keep={f:open(f).read() for f in files}; out=[]
    try:
        for f,s in keep.items():
            assert s.count(a)==1,(name,f,s.count(a)); open(f,'w').write(s.replace(a,b))
        for svc in ('mobile',):
            if not any(f.startswith('services/'+svc) for f in files) or (only and svc not in only[0]): continue
            res,ts=jest(svc); n=re.search(r'(\d+) failed',res or '')
            out.append(f"{svc}: "+(f"killed ({n.group(1)})" if n and not ts else 'TS-ERROR' if ts else 'SURVIVED' if res else 'NO RESULT'))
            if not n or ts: alive.append((name,svc))
    finally:
        for f,s in keep.items(): open(f,'w').write(s)
    print(name,'=>','; '.join(out),flush=True)
print(f'Result: {len(M)} mutants; not killed: {alive or "none"}')
