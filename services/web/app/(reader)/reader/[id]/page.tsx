'use client';

import { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { apiFetch } from '@/lib/api';
import { resumePhraseIndex, formatTimecode, Phrase, Fragment, extractChapters } from '@/lib/reader-utils';
import { createPhraseNavigator, isReadable, SavedIndexOutcome } from '@/lib/phrase-navigation';
import { readingModeFor, TIME_SKIP_SECONDS, ReaderView } from '@/lib/reader-mode';
import { EligiblePosition } from '@/lib/playback/contracts';
import {
  assessPlace, controlsFor, historicalPlace, noticeFor, playbackBundle, ReadingPlace, textPlaceUnconfirmed, textPosition,
} from '@/lib/playback/reader-playback';
import { useReaderPlayback } from '@/lib/playback/use-reader-playback';
import { bindMediaSession, createWebMedia } from '@/lib/playback/web-media-adapter';
import { openProgress, ProgressSession } from '@/lib/progress-sync';
import {
  applyTextSelection,
  addFragment,
  removeFragment,
  replaceFragments,
  EMPTY_SELECTION,
  SelectionState,
} from '@/lib/fragment-selection';
import { loadPreferences, savePreferences, FontSize, FONT_SIZES, ReadingLayout } from '@/lib/reader-preferences';
import FragmentPopover from '@/components/FragmentPopover';
import FragmentSheet from '@/components/FragmentSheet';
import ChapterSheet from '@/components/ChapterSheet';
import SpeedSelector from '@/components/SpeedSelector';
import ReaderTopBar from '@/components/ReaderTopBar';
import PhraseRenderer from '@/components/PhraseRenderer';
import PagedReader from '@/components/PagedReader';
import ReaderTutorial, { hasSeenReaderTutorial } from '@/components/ReaderTutorial';
import AudioTutorial from '@/components/AudioTutorial';
import { hasSeenAudioTutorial } from '@/lib/tutorial-flags';
import { useReadingHeartbeat } from '@/lib/use-reading-heartbeat';
import { useTranslation } from '@/lib/i18n';

const FONT_SIZE_CLASSES: Record<FontSize, string> = {
  sm: 'text-base',
  md: 'text-lg',
  lg: 'text-xl',
  xl: 'text-2xl',
};

type Book = {
  id: string;
  title: string;
  author: string;
  collection: string | null;
  audioFileUrl: string | null;
  audioStreamUrl: string | null;
  textFileUrl: string | null;
  isFree: boolean;
};

type AudioBookmark = {
  phraseIndex: number;
};

const createMedia = createWebMedia();

/** Another book is another reader: nothing of the previous one, text, place or player, carries over. */
export default function ReaderPage() {
  const { id } = useParams<{ id: string }>();
  return <BookReader key={id} bookId={id} />;
}

function BookReader({ bookId }: { bookId: string }) {
  const router = useRouter();
  const { t } = useTranslation();
  const ta = t.reader.audio;

  const [book, setBook] = useState<Book | null>(null);
  const [phrases, setPhrases] = useState<Phrase[]>([]);
  const [rawText, setRawText] = useState('');
  const [savedPhraseIndex, setSavedPhraseIndex] = useState(0);
  const [mode, setMode] = useState<ReaderView>('reading');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  /** Where the user is reading: what the server has, then whatever is reached during this visit. */
  const [place, setPlace] = useState<ReadingPlace | null>(null);
  const [speed, setSpeed] = useState(1);
  const [scrollProgress, setScrollProgress] = useState(0);

  // Reading preferences
  const [fontSize, setFontSize] = useState<FontSize>('md');
  const [darkMode, setDarkMode] = useState(false);
  const [readingLayout, setReadingLayout] = useState<ReadingLayout>('paged');
  const [pagedPhraseIndex, setPagedPhraseIndex] = useState(-1);

  // Fragment state
  const [fragments, setFragments] = useState<Fragment[]>([]);
  const [selection, setSelection] = useState<SelectionState>(EMPTY_SELECTION);
  const [showDrawer, setShowDrawer] = useState(false);
  const [showChapterDrawer, setShowChapterDrawer] = useState(false);

  // Audio bookmark — set when user taps "Citar" in listening mode
  const [audioBookmark, setAudioBookmark] = useState<AudioBookmark | null>(null);
  const [showQuoteChoice, setShowQuoteChoice] = useState(false);

  // First-open tutorial
  const [showTutorial, setShowTutorial] = useState(false);
  const [showAudioTutorial, setShowAudioTutorial] = useState(false);

  // Play confirmation — shown when user hits play with saved progress
  const [showPlayConfirm, setShowPlayConfirm] = useState(false);
  // Which mode the play confirm is for (affects whether "Toca donde vas leyendo" is offered)
  const [playConfirmTargetMode, setPlayConfirmTargetMode] = useState<'audio' | 'escucha-activa'>('escucha-activa');

  // Tap-to-sync — user taps a phrase to set audio start position
  const [tapToSyncActive, setTapToSyncActive] = useState(false);
  // Phrase the user tapped while narration is playing — pending a confirm so an
  // accidental tap doesn't yank them away from their place (null = no pending).
  const [pendingJumpIndex, setPendingJumpIndex] = useState<number | null>(null);

  /** Opening a book scrolls and paginates by itself. That is not reading, and must not be saved. */
  const readerActedRef = useRef(false);
  const progressRef = useRef<ProgressSession | null>(null);
  const phraseRefs = useRef<(HTMLElement | null)[]>([]);

  // ── Reading preferences ───────────────────────────────────────────────────

  useEffect(() => {
    const prefs = loadPreferences();
    setFontSize(prefs.fontSize);
    setDarkMode(prefs.darkMode);
    setSpeed(prefs.speed);
    setReadingLayout(prefs.readingLayout);
  }, []);

  useEffect(() => {
    savePreferences({ fontSize, darkMode, speed, readingLayout });
  }, [fontSize, darkMode, speed, readingLayout]);

  // ── Data fetching ─────────────────────────────────────────────────────────

  useEffect(() => {
    if (!bookId) return;

    const token = typeof window !== 'undefined' ? localStorage.getItem('access_token') : null;

    // A shared quote card can bring a logged-out viewer straight to a book (the
    // acquisition funnel). Reading requires auth, so send them to sign in and
    // return here — don't dead-end on the guarded book fetch.
    if (!token) {
      router.replace(`/login?next=${encodeURIComponent(`/reader/${bookId}`)}`);
      return;
    }

    Promise.all([
      apiFetch(`/books/${bookId}`),
      apiFetch(`/books/${bookId}/sync-map`).catch(() => null),
      apiFetch(`/books/${bookId}/progress`).catch(() => null),
      token ? apiFetch(`/books/${bookId}/fragments`).catch(() => []) : Promise.resolve([]),
    ])
      .then(([bookData, syncMapData, progressData, fragmentsData]) => {
        setBook(bookData);
        if (bookData.isFree) {
          apiFetch(`/library/${bookId}`, { method: 'POST' }).catch(() => {});
        }
        if (syncMapData?.phrases) setPhrases(syncMapData.phrases);
        const saved = historicalPlace(progressData);
        // Opens the text there. The audio never goes there by itself, and nothing is written.
        setSavedPhraseIndex(textPosition(syncMapData?.phrases ?? [], saved) ?? 0);
        setPlace(saved);
        setFragments(fragmentsData ?? []);

        if (bookData.textFileUrl && !syncMapData?.phrases?.length) {
          fetch(bookData.textFileUrl)
            .then((r) => r.text())
            .then(setRawText)
            .catch(() => {});
        }
      })
      .catch((err) => setError(err.message ?? 'Error loading book'))
      .finally(() => {
        setLoading(false);
        if (!hasSeenReaderTutorial()) setShowTutorial(true);
      });
  }, [bookId, router]);

  // ── Scroll to saved phrase on load ────────────────────────────────────────

  useEffect(() => {
    if (savedPhraseIndex > 0 && phrases.length > 0) {
      phraseRefs.current[savedPhraseIndex]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [savedPhraseIndex, phrases]);

  // ── Progress writes ───────────────────────────────────────────────────────

  useEffect(() => {
    const acted = (e: Event) => {
      // Buttons around the text (font size, menus) may lay it out again without any reading.
      const on = e.target;
      const around = e.type !== 'wheel' && e.type !== 'keydown' && on instanceof Element
        && on !== document.documentElement && !on.closest('[data-reading-area]');
      if (!around) readerActedRef.current = true;
    };
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
    events.forEach((e) => window.addEventListener(e, acted, { passive: true }));
    return () => events.forEach((e) => window.removeEventListener(e, acted));
  }, []);

  const navigator = useMemo(() => createPhraseNavigator(phrases), [phrases]);
  const bundle = useMemo(() => playbackBundle(navigator, phrases), [navigator, phrases]);

  useEffect(() => {
    const progress = openProgress(bookId);
    progressRef.current = progress;
    const leave = () => progress.flushBeforeExit();
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('pagehide', leave);
      progress.close();
    };
  }, [bookId]);

  /** The one way to save a reading position. The order of the calls is the order of the user's intents. */
  const saveReadingPlace = useCallback((phraseIndex: number, delayMs: number) => {
    if (progressRef.current?.record(phraseIndex, delayMs)) setPlace({ index: phraseIndex, source: bundle });
  }, [bundle]);

  /** The last confirmed audio position of this visit, apart from the reading place (D-3). The server cannot store it. */
  const heardRef = useRef<number | null>(null);

  /** Reading at this position of the list: its canonical index is saved, whether or not it has audio (K-1). */
  const saveReadingAt = useCallback((position: number) => {
    const index = navigator.readingIndexAt(position);
    if (index !== null) saveReadingPlace(index, 1500); // without a safe identity there is nothing to save
  }, [navigator, saveReadingPlace]);

  const canBePlace = useCallback(
    (i: number) => isReadable(phrases[i]) && navigator.readingIndexAt(i) !== null, [phrases, navigator]);

  // Only positions the controller vouches for arrive here. The endpoint stores one reading position,
  // so a position that may move only the audio (text hidden, or no phrase) has nowhere to go.
  const handleEligiblePosition = useCallback((position: EligiblePosition) => {
    heardRef.current = position.seconds;
    if (position.phraseIndex !== null && position.streams.includes('reading')) saveReadingPlace(position.phraseIndex, 2000);
  }, [saveReadingPlace]);

  // A new view or font lays the text out again, which is not reading. What was reached in the old one is sent now.
  useEffect(() => {
    readerActedRef.current = false;
    progressRef.current?.flush();
  }, [mode, fontSize, readingLayout]);

  // ── Playback ──────────────────────────────────────────────────────────────

  const audioUrl = book ? book.audioStreamUrl ?? book.audioFileUrl : null;
  const refreshUrl = useCallback(async () => {
    const fresh: Book = await apiFetch(`/books/${bookId}`); // presigned URLs expire
    return (fresh.audioStreamUrl ?? fresh.audioFileUrl) as string;
  }, [bookId]);
  // Coming from reading, the user says where to go on before anything plays (D-3, Q-M1-1).
  const asking = showPlayConfirm || showAudioTutorial || tapToSyncActive;
  const playback = useReaderPlayback({
    url: audioUrl,
    bundle,
    navigator,
    mode: readingModeFor(mode),
    rate: speed,
    skipSeconds: TIME_SKIP_SECONDS,
    createMedia,
    refreshUrl,
    hold: asking,
    onEligiblePosition: handleEligiblePosition,
    attach: useCallback((c: Parameters<typeof bindMediaSession>[0]) => bindMediaSession(c, TIME_SKIP_SECONDS), []),
  });
  const { snapshot } = playback;
  const playing = snapshot.wantsPlay;
  const narratedIndex = snapshot.highlight?.position ?? -1;
  const activePhraseIndex = mode === 'reading' ? -1 : narratedIndex; // the text alone carries no highlight
  const currentTime = snapshot.pendingTarget ?? snapshot.enginePosition ?? 0;

  useReadingHeartbeat(bookId ?? null, narratedIndex);

  useEffect(() => {
    if (snapshot.state === 'ENDED') heardRef.current = null; // heard to the end: nothing to continue
  }, [snapshot.state]);

  // ── Auto-scroll in Escucha Activa mode ────────────────────────────────────

  useEffect(() => {
    if (mode === 'escucha-activa' && activePhraseIndex >= 0) {
      phraseRefs.current[activePhraseIndex]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [mode, activePhraseIndex]);

  // ── Scroll-based reading progress (drives the top-bar indicator) ──────────
  // Cheap O(1) read of the document scroll fraction, rAF-throttled. Re-runs when
  // content height changes (phrases loaded, mode switch, font size) so the ratio
  // stays accurate.
  useEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      const doc = document.documentElement;
      const max = doc.scrollHeight - doc.clientHeight;
      setScrollProgress(max > 0 ? Math.min(1, Math.max(0, doc.scrollTop / max)) : 0);
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [phrases, mode, fontSize]);

  // Persist reading position from scroll (silent reading). It never
  // touches savedPhraseIndex (which drives the on-load jump), so saving can't yank
  // the user's scroll.
  useEffect(() => {
    if (mode !== 'reading' || phrases.length === 0) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const save = () => {
      timer = null;
      const at = resumePhraseIndex(
        phrases,
        (i) => phraseRefs.current[i]?.getBoundingClientRect().bottom ?? null,
        undefined,
        canBePlace,
      );
      if (at >= 0) saveReadingAt(at);
    };
    const onScroll = () => {
      if (!readerActedRef.current) return;
      timer ??= setTimeout(save, 300); // the writer paces what is sent
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (timer) clearTimeout(timer);
    };
  }, [mode, phrases, canBePlace, saveReadingAt]);

  // ── Controls ──────────────────────────────────────────────────────────────

  /** Returns false, and does nothing, when the outcome names no target. There is no fallback time. */
  const goTo = useCallback((outcome: SavedIndexOutcome, play: boolean): boolean => {
    if (outcome.kind !== 'target') return false;
    playback.goTo(outcome.target, play);
    return true;
  }, [playback]);

  /** The one way from reading to listening: the text stays, and the user is asked where to start. */
  const openListening = useCallback(() => {
    setPlayConfirmTargetMode('escucha-activa');
    setMode('escucha-activa');
    if (!hasSeenAudioTutorial()) setShowAudioTutorial(true);
    else setShowPlayConfirm(true);
  }, []);

  // FAB: dedicated to Modo Escucha Activa (text visible + audio highlighted).
  // In audio mode it brings the text back. In escucha-activa it toggles play/pause.
  const handleFabClick = useCallback(() => {
    if (mode === 'escucha-activa') {
      playback.toggle();
      return;
    }
    if (mode === 'audio') {
      // Bring text back without stopping audio
      setMode('escucha-activa');
      return;
    }
    openListening();
  }, [mode, playback, openListening]);

  const handleContinueListening = useCallback(() => {
    setShowPlayConfirm(false);
    const heard = heardRef.current;
    // Usually the player still stands there: no need to move it.
    const there = heard !== null && snapshot.eligibility.eligible && Math.abs((snapshot.estimate ?? -1) - heard) < 1;
    if (heard !== null && !there) playback.scrub(heard);
    playback.play();
  }, [playback, snapshot]);

  const handlePlayFromProgress = useCallback(() => {
    setShowPlayConfirm(false);
    if (place) goTo(navigator.resolveSavedIndex(place.index), true);
  }, [place, navigator, goTo]);

  const handlePlayFromStart = useCallback(() => {
    setShowPlayConfirm(false);
    playback.playFromStart();
  }, [playback]);

  // User chose to tap the phrase where they are reading
  const handlePlayFromTap = useCallback(() => {
    setShowPlayConfirm(false);
    setMode('escucha-activa'); // ensure text is visible for tapping
    setTapToSyncActive(true);
  }, []);

  // Called when user taps a phrase in tap-to-sync mode
  const handleTapToSync = useCallback((idx: number) => {
    // Nothing narrated to start from here: keep waiting for another tap (or Cancel).
    if (!goTo(navigator.resolveSelection(idx), true)) return;
    setShowPlayConfirm(false);
    setTapToSyncActive(false);
    setMode('escucha-activa');
  }, [navigator, goTo]);

  const handleScrub = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    playback.scrub(Number(e.target.value));
  }, [playback]);

  /** Back to the text alone. The playback hook pauses the audio; a question or tap still open is void. */
  const leaveListening = useCallback(() => {
    // Positions arrive once per phrase; this is the exact one. A jump still under way does not count as heard (I-4).
    if (snapshot.state !== 'ENDED' && snapshot.legitimate !== null) heardRef.current = snapshot.legitimate;
    setShowPlayConfirm(false);
    setTapToSyncActive(false);
    setPendingJumpIndex(null);
    setMode('reading');
  }, [snapshot]);

  // Nav bar button: opens the audio experience. Defaults to Escucha Activa
  // (full text + moving highlight) — readers reported the old text-hidden
  // "Now Playing" default was disorienting ("shows only the active part, can't
  // come back"). The text-hidden player is still available via the "Solo audio"
  // toggle inside the Escucha Activa panel. From any audio mode → back to reading.
  const handleNavAudioButton = useCallback(() => {
    if (mode === 'reading') openListening();
    else leaveListening();
  }, [mode, openListening, leaveListening]);

  // ── Quote from audio ──────────────────────────────────────────────────────

  const handleQuoteFromAudio = useCallback(() => {
    playback.pause();
    setAudioBookmark({ phraseIndex: Math.max(0, activePhraseIndex) });
    setShowQuoteChoice(true);
  }, [activePhraseIndex, playback]);

  const handleOpenInReading = useCallback(() => {
    setShowQuoteChoice(false);
    leaveListening(); // always go to reading so user can select text
    const idx = audioBookmark?.phraseIndex ?? 0;
    setTimeout(() => {
      phraseRefs.current[idx]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 100);
  }, [audioBookmark, leaveListening]);

  const handleBookmarkAndContinue = useCallback(() => {
    setShowQuoteChoice(false);
    playback.play();
  }, [playback]);

  const handleResumeAudio = useCallback(() => {
    setAudioBookmark(null);
    openListening(); // this too is a return from reading. Continuing is offered first
  }, [openListening]);

  // ── Text selection handler ────────────────────────────────────────────────

  const handleTextPointerDown = useCallback(() => {
    // Clear stale selection before a new gesture so the old popover
    // doesn't block the user from making a fresh selection on mobile.
    if (selection.showPopover) {
      setSelection(EMPTY_SELECTION);
      window.getSelection()?.removeAllRanges();
    }
  }, [selection.showPopover]);

  const handleTextPointerUp = useCallback((e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button === 2) return;

    const checkSelection = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) return;
      const text = sel.toString();
      setSelection(applyTextSelection(text));
    };

    // Touch browsers finalise the selection range ~50ms after pointerup.
    if (e.pointerType === 'touch') {
      setTimeout(checkSelection, 50);
    } else {
      checkSelection();
    }
  }, []);

  const handlePhraseClick = useCallback((idx: number) => {
    if (mode === 'reading') {
      // The reader is here. The audio keeps its own place.
      saveReadingAt(idx);
      return;
    }
    if (asking) { // a tap also answers the question
      handleTapToSync(idx);
      return;
    }
    // Once narration is playing, confirm before jumping — an accidental tap
    // shouldn't move the listener away from where they are.
    if (playing) {
      // Confirm the phrase the audio would really move to; with no target, don't ask.
      const outcome = navigator.resolveSelection(idx);
      if (outcome.kind === 'target') setPendingJumpIndex(outcome.target.position);
      return;
    }
    goTo(navigator.resolveSelection(idx), false);
  }, [mode, saveReadingAt, asking, handleTapToSync, navigator, playing, goTo]);

  const handleConfirmJump = useCallback(() => {
    if (pendingJumpIndex !== null) {
      goTo(navigator.resolveSelection(pendingJumpIndex), true);
    }
    setPendingJumpIndex(null);
  }, [pendingJumpIndex, navigator, goTo]);

  const handleCancelJump = useCallback(() => setPendingJumpIndex(null), []);

  const handleStartSelection = useCallback((idx: number, e: React.MouseEvent) => {
    e.preventDefault();
    if (mode !== 'reading' && !asking) goTo(navigator.resolveSelection(idx), false);
  }, [mode, asking, navigator, goTo]);

  // ── Fragment CRUD callbacks ───────────────────────────────────────────────

  const handleSaveFragment = useCallback(async () => {
    if (!selection.text || !bookId) return;
    try {
      const created = await apiFetch('/fragments', {
        method: 'POST',
        body: JSON.stringify({ bookId, text: selection.text }),
      });
      setFragments((prev) => addFragment(prev, created));
    } catch {}
    setSelection(EMPTY_SELECTION);
    window.getSelection()?.removeAllRanges();
  }, [selection.text, bookId]);

  const handleCancelPopover = useCallback(() => {
    setSelection(EMPTY_SELECTION);
    window.getSelection()?.removeAllRanges();
  }, []);

  const handleDeleteFragment = useCallback(async (id: string) => {
    try {
      await apiFetch(`/fragments/${id}`, { method: 'DELETE' });
      setFragments((prev) => removeFragment(prev, id));
    } catch {}
  }, []);

  const handleCombineFragments = useCallback(async (ids: string[]) => {
    try {
      const combined = await apiFetch('/fragments/combine', {
        method: 'POST',
        body: JSON.stringify({ fragmentIds: ids }),
      });
      setFragments((prev) => replaceFragments(prev, ids, combined));
    } catch {}
  }, []);

  const handleNoteUpdate = useCallback(async (id: string, note: string) => {
    try {
      const updated = await apiFetch(`/fragments/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ note }),
      });
      setFragments((prev) => prev.map((f) => (f.id === id ? updated : f)));
    } catch {}
  }, []);

  // ── Chapters ──────────────────────────────────────────────────────────────

  const chapters = useMemo(() => extractChapters(phrases), [phrases]);

  const handleChapterSelect = useCallback((phraseIndex: number) => {
    // Chapters carry the canonical index; phraseRefs is keyed by array position.
    const position = phrases.findIndex((p) => p.type === 'heading' && p.index === phraseIndex);
    readerActedRef.current = true;
    phraseRefs.current[position]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [phrases]);

  // Paged mode reports the current page's first phrase — drives the progress
  // indicator and persists the resume position (debounced), same endpoint the
  // scroll and audio paths use.
  const handlePagePhraseChange = useCallback((position: number, turned: boolean) => {
    setPagedPhraseIndex(position);
    // While listening, handleEligiblePosition owns persistence. A page that only moved in a new layout was not turned.
    if (mode === 'reading' && turned) saveReadingAt(position);
  }, [mode, saveReadingAt]);

  // ── Span CSS helper ───────────────────────────────────────────────────────

  const getSpanClass = useCallback((i: number) => {
    // Yellow reads well on the dark reading background but washes out on the light
    // one — use a clear blue highlight in light mode.
    if (activePhraseIndex === i)
      return darkMode ? 'bg-yellow-200 text-gray-900' : 'bg-sky-300 text-gray-900';
    if (audioBookmark?.phraseIndex === i) return 'ring-2 ring-orange-400 rounded';
    if (tapToSyncActive) return 'cursor-pointer hover:bg-blue-100 hover:text-blue-900 transition-colors';
    return '';
  }, [activePhraseIndex, audioBookmark, tapToSyncActive, darkMode]);

  // ── Render ────────────────────────────────────────────────────────────────

  if (loading) return <LoadingScreen />;
  if (error || !book) return <ErrorScreen message={error || t.reader.bookNotFound} />;

  const hasAudio = Boolean(audioUrl);
  const hasSync = phrases.length > 0;
  const effDuration = snapshot.durationSeconds;
  // Multi-hour audiobooks → HH:MM:SS; keep both labels on the same format.
  const showHours = effDuration >= 3600;
  const fontSizeClass = FONT_SIZE_CLASSES[fontSize];

  // Paged layout applies to reading AND Escucha Activa of a synced book (audio
  // mode hides the text). In Escucha Activa the page auto-flips to the narrated
  // phrase; the sync map itself is untouched.
  const pagedActive =
    readingLayout === 'paged' && hasSync && (mode === 'reading' || mode === 'escucha-activa');

  const transport = controlsFor(navigator, readingModeFor(mode), snapshot);
  const placeStanding = assessPlace(navigator, place, bundle);
  const placeOutcome = navigator.resolveSavedIndex(place?.index);
  const placeTarget = placeOutcome.kind === 'target' ? placeOutcome.target.position : null;
  const placeUnverified = placeStanding === 'unverified';
  const textUnconfirmed = mode === 'reading' && textPlaceUnconfirmed(phrases, place, bundle);
  const notice = noticeFor(snapshot);
  const noticeText = notice && {
    'no-sync': ta.noSyncWarning, 'position-lost': ta.positionLost, 'seek-failed': ta.seekFailed, failed: ta.playbackFailed,
  }[notice];

  // Reading progress for the top-bar indicator: while listening it tracks the
  // narrated phrase; while reading it's the page position (paged) or scroll.
  const lastPhraseIdx = phrases.length - 1;
  const listeningProgress =
    lastPhraseIdx > 0 && activePhraseIndex >= 0 ? activePhraseIndex / lastPhraseIdx : null;
  const pagedProgress =
    lastPhraseIdx > 0 && pagedPhraseIndex >= 0 ? pagedPhraseIndex / lastPhraseIdx : null;
  const readingProgress = mode === 'reading'
    ? (pagedActive ? (pagedProgress ?? 0) : scrollProgress)
    : (listeningProgress ?? (pagedActive ? (pagedProgress ?? 0) : scrollProgress));

  return (
    <div className={['flex flex-col md:flex-row min-h-screen', darkMode ? 'bg-gray-950 text-gray-100' : 'bg-white text-gray-800'].join(' ')}>
      {showTutorial && <ReaderTutorial onDismiss={() => setShowTutorial(false)} />}
      {showAudioTutorial && (
        <AudioTutorial
          onDismiss={() => {
            setShowAudioTutorial(false);
            setShowPlayConfirm(true);
          }}
        />
      )}

      {/* ── Top bar ─────────────────────────────────────────────────────── */}
      <ReaderTopBar
        title={book.title}
        dark={darkMode}
        fontSize={fontSize}
        onFontDecrease={() => {
          const idx = FONT_SIZES.indexOf(fontSize);
          if (idx > 0) setFontSize(FONT_SIZES[idx - 1]);
        }}
        onFontIncrease={() => {
          const idx = FONT_SIZES.indexOf(fontSize);
          if (idx < FONT_SIZES.length - 1) setFontSize(FONT_SIZES[idx + 1]);
        }}
        onDarkToggle={() => setDarkMode((d) => !d)}
        onFragmentsToggle={() => setShowDrawer((v) => !v)}
        fragmentCount={fragments.length}
        hasAudio={hasAudio}
        mode={mode}
        onModeToggle={handleNavAudioButton}
        hasChapters={chapters.length > 0}
        onChaptersToggle={() => setShowChapterDrawer((v) => !v)}
        progress={readingProgress}
        readingLayout={readingLayout}
        onLayoutToggle={hasSync && mode === 'reading' ? () => setReadingLayout((l) => (l === 'paged' ? 'scroll' : 'paged')) : undefined}
      />

      {/* The text stands at a place from an earlier visit. Gone once the user reaches a place in this one. */}
      {textUnconfirmed && (
        <p role="status" className="pointer-events-none fixed bottom-16 left-4 right-24 z-30 max-w-sm rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700 shadow-md">
          {ta.textPlaceUnconfirmed}
        </p>
      )}

      {/* ── Tap-to-sync overlay instruction ─────────────────────────────── */}
      {tapToSyncActive && (
        <div className="fixed top-14 left-0 right-0 z-40 bg-blue-600 text-white px-4 py-2.5 flex items-center justify-between shadow-md">
          <span className="text-sm font-medium flex items-center gap-2">
            <TouchIcon />
            {ta.tapToSyncBanner}
          </span>
          <button
            onClick={leaveListening}
            className="text-blue-200 hover:text-white text-xs underline ml-4"
          >
            {ta.cancel}
          </button>
        </div>
      )}

      {/* ── Modo Audio: Now Playing (text hidden) ───────────────────────── */}
      {mode === 'audio' && hasAudio && (
        <main className="flex-1 flex flex-col items-center justify-center min-h-screen px-6 pt-14 pb-10">
          <div className={['w-36 h-36 rounded-3xl flex items-center justify-center mx-auto mb-6 shadow-xl', darkMode ? 'bg-blue-900' : 'bg-blue-600'].join(' ')}>
            <svg className="w-16 h-16 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5}>
              <path d="M3 18v-6a9 9 0 0118 0v6" />
              <path d="M21 19a2 2 0 01-2 2h-1a2 2 0 01-2-2v-3a2 2 0 012-2h3z" />
              <path d="M3 19a2 2 0 002 2h1a2 2 0 002-2v-3a2 2 0 00-2-2H3z" />
            </svg>
          </div>
          <h1 className={['text-xl font-bold text-center mb-1', darkMode ? 'text-white' : 'text-gray-900'].join(' ')}>{book.title}</h1>
          <p className="text-sm text-gray-500 mb-8 text-center">{book.author}</p>
          <div className="w-full max-w-xs">
            {noticeText && <PlaybackNoticeBox text={noticeText} />}
            <div className="mb-5"><SpeedSelector speed={speed} onChange={setSpeed} /></div>
            <div className="flex items-center justify-center gap-5 mb-5">
              <button onClick={() => playback.step(-1)} disabled={asking}
                aria-label={ta.rewind10} className="flex flex-col items-center gap-0.5 text-gray-500 hover:text-blue-600 transition">
                <ReplayIcon /><span className="text-[10px]">10s</span>
              </button>
              <button onClick={playback.toggle} disabled={asking} className="w-16 h-16 rounded-full bg-blue-600 hover:bg-blue-700 text-white flex items-center justify-center shadow-md transition" aria-label={playing ? ta.pause : ta.play}>
                {playing ? <PauseIcon /> : <PlayIcon />}
              </button>
              <button onClick={() => playback.step(1)} disabled={asking}
                aria-label={ta.forward10} className="flex flex-col items-center gap-0.5 text-gray-500 hover:text-blue-600 transition">
                <ForwardIcon /><span className="text-[10px]">10s</span>
              </button>
            </div>
            <div className="mb-5">
              <input type="range" min={0} max={effDuration || 0} value={currentTime} step={0.1} disabled={asking} onChange={handleScrub} className="w-full accent-blue-600" />
              <div className="flex justify-between text-xs text-gray-400 mt-1">
                <span>{formatTimecode(currentTime, showHours)}</span><span>{formatTimecode(effDuration, showHours)}</span>
              </div>
            </div>
            <button onClick={() => setMode('escucha-activa')}
              className="w-full border border-gray-300 hover:border-blue-400 hover:text-blue-600 text-gray-600 py-2.5 rounded-xl text-sm font-medium transition">
              {ta.viewText}
            </button>
          </div>
        </main>
      )}

      {/* ── Text column: paged view (reading / Escucha Activa) or scroll ─── */}
      {pagedActive ? (
        <div
          data-reading-area
          className={[
            mode === 'escucha-activa'
              ? 'flex-1 min-w-0'                               // in-flow beside the audio sidebar
              : 'fixed left-0 right-0 top-12 bottom-0 z-10',   // full reading area under the top bar
            // Match the scroll column: selection → fragment popover only while
            // reading; disable text selection in audio / Escucha Activa.
            mode !== 'reading' ? 'select-none' : '',
          ].join(' ')}
          // Escucha Activa: fill the viewport height and pad below the fixed top
          // bar (paged content sits in-flow, so it can't use `top-12`).
          style={mode === 'escucha-activa' ? { height: '100dvh', paddingTop: '3rem' } : undefined}
          // Paged reading: capture text selection so a passage can be saved as a
          // Fragmento, exactly as the scroll column does. Without this the paged
          // view offered no way to save quotes.
          onPointerDown={mode === 'reading' ? handleTextPointerDown : undefined}
          onPointerUp={mode === 'reading' ? handleTextPointerUp : undefined}
        >
          <PagedReader
            phrases={phrases}
            phraseRefs={phraseRefs}
            fontSizeClass={fontSizeClass}
            dark={darkMode}
            getSpanClass={getSpanClass}
            onPhraseClick={handlePhraseClick}
            onPhraseContextMenu={handleStartSelection}
            initialPhraseIndex={mode === 'escucha-activa' && activePhraseIndex >= 0 ? activePhraseIndex : savedPhraseIndex}
            onPagePhraseChange={handlePagePhraseChange}
            canBePlace={canBePlace}
            followActive={mode === 'escucha-activa'}
            activePhraseIndex={activePhraseIndex}
          />
        </div>
      ) : (
      <main data-reading-area className={[
        'flex-1 max-w-2xl mx-auto px-6 pt-14 md:pt-16',
        mode === 'audio' ? 'hidden' : '',
        // Extra bottom room on mobile so the end of the text can scroll clear of
        // the docked control sheet; desktop keeps normal padding (side sidebar).
        mode === 'escucha-activa' ? 'pb-[70vh] md:pb-16' : 'pb-10 md:pb-16',
      ].join(' ')}>
        <header className="mb-8">
          <h1 className="text-2xl font-bold text-gray-900">{book.title}</h1>
          <p className="text-gray-500 text-sm mt-1">{book.author}</p>
        </header>

        <div
          className={['leading-relaxed', fontSizeClass, mode !== 'reading' ? 'select-none' : ''].join(' ')}
          onPointerDown={mode !== 'reading' ? undefined : handleTextPointerDown}
          onPointerUp={mode !== 'reading' ? undefined : handleTextPointerUp}
        >
          {hasSync ? (
            <PhraseRenderer
              phrases={phrases}
              phraseRefs={phraseRefs}
              getSpanClass={getSpanClass}
              onPhraseClick={handlePhraseClick}
              onPhraseContextMenu={handleStartSelection}
              dark={darkMode}
              tapToSyncActive={tapToSyncActive}
            />
          ) : rawText ? (
            <p className="whitespace-pre-wrap">{rawText}</p>
          ) : (
            <p className="text-gray-400 italic">{t.reader.noContent}</p>
          )}
        </div>
      </main>
      )}

      {/* ── Audio sidebar ────────────────────────────────────────────────── */}
      {hasAudio && (
        <>
          {/* FAB — dedicated to Modo Escucha Activa. Hidden in audio mode (background). */}
          {mode !== 'audio' && (
            <button
              onClick={handleFabClick}
              className={[
                'fixed bottom-6 right-6 w-14 h-14 rounded-full shadow-lg flex items-center justify-center z-50 transition bg-blue-600 text-white',
                // In escucha-activa the docked control panel (bottom sheet on
                // mobile, sidebar on desktop) owns play/pause, so the FAB is
                // redundant on every breakpoint there.
                mode === 'escucha-activa' ? 'hidden' : '',
              ].join(' ')}
              aria-label={
                mode === 'reading' ? ta.openListening
                : playing ? ta.pause : ta.play
              }
            >
              {mode === 'reading' ? <HeadphonesSmIcon /> : playing ? <PauseIcon /> : <PlayIcon />}
            </button>
          )}

          {/* Play confirmation card — appears above the floating button */}
          {showPlayConfirm && (
            <div className="fixed bottom-24 right-4 z-50 bg-white rounded-2xl shadow-2xl border border-gray-100 w-72 p-4">
              <p className="text-sm font-semibold text-gray-900 mb-1">{ta.whereToStart}</p>
              <p className="text-xs text-gray-500 mb-4">
                {ta.whereToStartSub}
              </p>
              <div className="flex flex-col gap-2">
                {heardRef.current !== null && (
                  <button
                    onClick={handleContinueListening}
                    className="w-full bg-blue-600 hover:bg-blue-700 text-white px-3 py-2.5 rounded-xl text-sm font-medium transition"
                  >
                    {ta.continueListening(formatTimecode(heardRef.current, showHours))}
                  </button>
                )}
                {navigator.narratedPositions.length > 0 && playConfirmTargetMode === 'escucha-activa' && (
                  <button
                    onClick={handlePlayFromTap}
                    className="w-full bg-blue-600 hover:bg-blue-700 text-white py-2.5 rounded-xl text-sm font-medium transition flex items-center justify-center gap-2"
                  >
                    <TouchIcon />
                    {ta.tapWhereReading}
                  </button>
                )}
                {placeUnverified && (
                  <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    {ta.placeNeedsReview}
                  </p>
                )}
                {placeTarget !== null && placeStanding !== 'none' && placeStanding !== 'invalid' && (
                  <button
                    onClick={handlePlayFromProgress}
                    className="w-full border border-blue-200 hover:border-blue-400 text-blue-700 px-3 py-2.5 rounded-xl text-sm font-medium transition"
                  >
                    {placeUnverified ? ta.startAtPhrase(placeTarget + 1) : ta.continueFromPhrase(placeTarget + 1)}
                    {placeUnverified && (
                      <span className="block text-xs font-normal italic text-gray-600 line-clamp-2">{phrases[placeTarget].text}</span>
                    )}
                  </button>
                )}
                <button
                  onClick={handlePlayFromStart}
                  className="w-full border border-gray-200 hover:border-gray-300 text-gray-700 py-2.5 rounded-xl text-sm font-medium transition"
                >
                  {ta.fromStart}
                </button>
                <button
                  onClick={leaveListening}
                  className="text-gray-400 hover:text-gray-600 text-xs py-1 transition"
                >
                  {ta.cancel}
                </button>
              </div>
            </div>
          )}

          {/* Confirm before jumping the narration mid-playback */}
          {pendingJumpIndex !== null && (
            <div className="fixed bottom-24 right-4 z-50 bg-white rounded-2xl shadow-2xl border border-gray-100 w-72 p-4">
              <p className="text-sm font-semibold text-gray-900 mb-1">{ta.moveNarrationHere}</p>
              <p className="text-xs text-gray-500 mb-4">
                {ta.moveNarrationSub(activePhraseIndex >= 0 ? activePhraseIndex + 1 : 1, pendingJumpIndex + 1)}
              </p>
              <div className="flex flex-col gap-2">
                <button
                  onClick={handleConfirmJump}
                  className="w-full bg-blue-600 hover:bg-blue-700 text-white py-2.5 rounded-xl text-sm font-medium transition"
                >
                  {ta.moveHere}
                </button>
                <button
                  onClick={handleCancelJump}
                  className="text-gray-400 hover:text-gray-600 text-xs py-1 transition"
                >
                  {ta.keepListening}
                </button>
              </div>
            </div>
          )}

          {/* Full controls: fixed bottom sheet on mobile, right sidebar on desktop */}
          <aside
            className={[
              // Mobile: a fixed bottom sheet so speed/transport are always
              // reachable. Previously this sat at the end of the flex-col flow —
              // i.e. below the ENTIRE book text — so on narrow viewports (incl.
              // Chrome windows under the md breakpoint) the controls could only
              // be reached by scrolling to the end of the book.
              // Desktop (md+): a normal sticky right sidebar (unchanged).
              'bg-gray-50 border-gray-200',
              'fixed inset-x-0 bottom-0 z-40 max-h-[70vh] overflow-y-auto rounded-t-2xl border-t shadow-[0_-4px_24px_rgba(0,0,0,0.12)]',
              'md:static md:inset-auto md:z-auto md:max-h-none md:overflow-visible md:w-72 md:flex-shrink-0 md:rounded-none md:border-t-0 md:border-l md:shadow-none',
              mode === 'escucha-activa' ? 'block' : 'hidden',
            ].join(' ')}
          >
            <div className="p-4 md:p-6 md:sticky md:top-12">
              {/* Header: mode label + close button */}
              <div className="flex items-center justify-between mb-4">
                <div>
                  <p className="text-xs font-semibold text-blue-600 uppercase tracking-wide mb-0.5">
                    {ta.panelTitle}
                  </p>
                  <p className="text-sm font-semibold text-gray-900 truncate">{book.title}</p>
                  <p className="text-xs text-gray-500 truncate">{book.author}</p>
                </div>
                <button
                  onClick={leaveListening}
                  aria-label={ta.closePanel}
                  className="flex-shrink-0 w-8 h-8 flex items-center justify-center rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-200 transition ml-2"
                >
                  <CloseIcon />
                </button>
              </div>

              {noticeText && <PlaybackNoticeBox text={noticeText} />}

              {/* Speed selector — top of panel for easy access */}
              <div className="mb-4"><SpeedSelector speed={speed} onChange={setSpeed} /></div>

              {/* Transport: ±2 narrated phrases, or ±10s when the book has none */}
              <div className="flex items-center justify-center gap-4 mb-4">
                <button
                  onClick={() => playback.step(-1)}
                  disabled={asking || !transport.backward}
                  aria-label={transport.kind === 'phrase' ? ta.backTwoPhrases : ta.rewind10}
                  className="flex flex-col items-center gap-0.5 text-gray-500 hover:text-blue-600 transition disabled:opacity-30 disabled:pointer-events-none"
                >
                  <ReplayIcon />
                  <span className="text-[10px]">{transport.kind === 'phrase' ? ta.twoPhrases : '10s'}</span>
                </button>

                <button
                  onClick={playback.toggle}
                  disabled={asking}
                  className="w-16 h-16 rounded-full bg-blue-600 hover:bg-blue-700 text-white flex items-center justify-center shadow-md transition disabled:opacity-30"
                  aria-label={playing ? ta.pause : ta.play}
                >
                  {playing ? <PauseIcon /> : <PlayIcon />}
                </button>

                <button
                  onClick={() => playback.step(1)}
                  disabled={asking || !transport.forward}
                  aria-label={transport.kind === 'phrase' ? ta.forwardTwoPhrases : ta.forward10}
                  className="flex flex-col items-center gap-0.5 text-gray-500 hover:text-blue-600 transition disabled:opacity-30 disabled:pointer-events-none"
                >
                  <ForwardIcon />
                  <span className="text-[10px]">{transport.kind === 'phrase' ? ta.twoPhrases : '10s'}</span>
                </button>
              </div>

              <div className="mb-6">
                <input
                  type="range"
                  min={0}
                  max={effDuration || 0}
                  value={currentTime}
                  step={0.1}
                  disabled={asking} onChange={handleScrub}
                  className="w-full accent-blue-600"
                />
                <div className="flex justify-between text-xs text-gray-400 mt-1">
                  <span>{formatTimecode(currentTime, showHours)}</span>
                  <span>{formatTimecode(effDuration, showHours)}</span>
                </div>
              </div>

              {/* Quote button */}
              <button
                onClick={handleQuoteFromAudio}
                className="w-full flex items-center justify-center gap-2 border border-gray-300 hover:border-blue-400 hover:text-blue-600 text-gray-700 py-2.5 rounded-xl text-sm font-medium transition"
              >
                <QuoteIcon />
                {ta.createQuote}
              </button>

              {/* Solo audio: hide the text for screen-off / earbud listening.
                  Audio keeps playing; "Ver texto" in that mode brings it back. */}
              <button
                onClick={() => setMode('audio')}
                className="mt-3 w-full text-xs text-gray-500 hover:text-blue-600 py-1.5 transition"
              >
                {ta.soloAudio}
              </button>
            </div>
          </aside>
        </>
      )}

      {/* ── Audio bookmark banner ────────────────────────────────────────── */}
      {audioBookmark && mode === 'reading' && !showQuoteChoice && (
        <div className="fixed bottom-0 left-0 right-0 z-40 bg-blue-600 text-white px-4 py-3 flex items-center justify-between shadow-lg">
          <span className="text-sm font-medium">
            {ta.quoteMarked(audioBookmark.phraseIndex + 1)}
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setAudioBookmark(null)}
              className="text-blue-200 hover:text-white text-xs underline"
            >
              {ta.discard}
            </button>
            <button
              onClick={handleResumeAudio}
              className="bg-white text-blue-600 text-sm font-semibold px-3 py-1 rounded-lg hover:bg-blue-50 transition"
            >
              {ta.goToAudio}
            </button>
          </div>
        </div>
      )}

      {/* ── Quote choice modal ───────────────────────────────────────────── */}
      {showQuoteChoice && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl w-full sm:max-w-sm p-6 shadow-2xl">
            <h3 className="text-base font-semibold text-gray-900 mb-1">{ta.quoteModalTitle}</h3>
            <p className="text-sm text-gray-500 mb-5">
              {ta.quoteModalSub}
            </p>
            <div className="flex flex-col gap-3">
              <button
                onClick={handleOpenInReading}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl font-medium transition text-sm"
              >
                {ta.openInReading}
              </button>
              <button
                onClick={handleBookmarkAndContinue}
                className="w-full border border-gray-300 hover:border-gray-400 text-gray-700 py-3 rounded-xl font-medium transition text-sm"
              >
                {ta.markAndContinue}
              </button>
              <button
                onClick={() => {
                  setShowQuoteChoice(false);
                  playback.play();
                }}
                className="w-full text-gray-400 hover:text-gray-600 py-2 text-sm transition"
              >
                {ta.cancel}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Fragment Popover ─────────────────────────────────────────────── */}
      {selection.showPopover && selection.text && (
        <FragmentPopover
          text={selection.text}
          onSave={handleSaveFragment}
          onCancel={handleCancelPopover}
          dark={darkMode}
        />
      )}

      {/* ── Fragment Sheet Drawer ────────────────────────────────────────── */}
      {showDrawer && (
        <FragmentSheet
          fragments={fragments}
          bookAuthor={book.author}
          bookTitle={book.title}
          bookCollection={book.collection}
          onClose={() => setShowDrawer(false)}
          onDelete={handleDeleteFragment}
          onCombine={handleCombineFragments}
          dark={darkMode}
        />
      )}

      {/* ── Chapter Sheet Drawer ─────────────────────────────────────────── */}
      {showChapterDrawer && (
        <ChapterSheet
          chapters={chapters}
          onChapterSelect={handleChapterSelect}
          onClose={() => setShowChapterDrawer(false)}
          dark={darkMode}
        />
      )}
    </div>
  );
}

function LoadingScreen() {
  return (
    <div className="flex items-center justify-center min-h-screen">
      <div className="animate-spin w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full" />
    </div>
  );
}

function ErrorScreen({ message }: { message: string }) {
  return (
    <div className="flex items-center justify-center min-h-screen px-4">
      <div className="text-center">
        <p className="text-gray-500 text-sm">{message}</p>
      </div>
    </div>
  );
}

function PlayIcon() {
  return (
    <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
      <path d="M8 5v14l11-7z" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
      <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
    </svg>
  );
}

function QuoteIcon() {
  return (
    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
    </svg>
  );
}

// Rotate-CCW (Lucide style) — replay / rewind
function PlaybackNoticeBox({ text }: { text: string }) {
  return (
    <div role="status" className="mb-4 px-3 py-2 bg-amber-50 border border-amber-200 rounded-lg">
      <p className="text-xs text-amber-700">{text}</p>
    </div>
  );
}
function ReplayIcon() {
  return (
    <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 3v5h5" />
    </svg>
  );
}

// Rotate-CW (Lucide style) — forward
function ForwardIcon() {
  return (
    <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 1 1-9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M21 3v5h-5" />
    </svg>
  );
}

function HeadphonesSmIcon() {
  return (
    <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
      <path d="M3 18v-6a9 9 0 0118 0v6" />
      <path d="M21 19a2 2 0 01-2 2h-1a2 2 0 01-2-2v-3a2 2 0 012-2h3z" />
      <path d="M3 19a2 2 0 002 2h1a2 2 0 002-2v-3a2 2 0 00-2-2H3z" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

function TouchIcon() {
  return (
    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 11V7a3 3 0 016 0v4" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 11H7a1 1 0 00-1 1v6a5 5 0 0010 0v-3a1 1 0 00-1-1h-2" />
    </svg>
  );
}
