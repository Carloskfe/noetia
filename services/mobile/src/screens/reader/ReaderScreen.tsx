import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, FlatList, Modal, SafeAreaView,
  StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { useRoute, useNavigation, RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Audio } from 'expo-av';
import { apiClient } from '../../api/client';
import { openOwner } from '../../auth/token-storage';
import { clubsApi, ClubMember } from '../../api/clubs';
import { AudioPlayerBar } from '../../components/AudioPlayerBar';
import { DownloadButton } from '../../components/DownloadButton';
import { ReadingModeTabs } from '../../components/ReadingModeTabs';
import { StartListeningSheet } from '../../components/StartListeningSheet';
import { useTranslation } from '../../i18n';
import { keepUnownedFragment, newLocalId, OfflineFragment, saveFragment } from '../../offline/fragment-storage';
import { toggleSelection, buildFragmentFromSelection } from '../../lib/fragment-selection';
import { createPhraseNavigator, NavigationDirection, NavigationTarget } from '../../lib/phrase-navigation';
import { isModeAvailable, isSameText, StartChoice, startChoices, TIME_SKIP_SECONDS } from '../../lib/reader-mode';
import type { ReadingMode } from '../../lib/reader-navigation';
import type { EligiblePosition } from '../../lib/playback/contracts';
import { createExpoMedia, SoundLike } from '../../lib/playback/expo-av-adapter';
import {
  assessPlace, controlsFor, historicalPlace, noticeFor, playbackBundle, ReadingPlace, textPlaceUnconfirmed, textPosition,
} from '../../lib/playback/reader-playback';
import { useReaderPlayback } from '../../lib/playback/use-reader-playback';
import { openProgress, ProgressSession } from '../../offline/progress-sync';
import { loadChapter } from '../../offline/book-storage';
import type { LibraryStackParamList } from '../../navigation/types';

type Route = RouteProp<LibraryStackParamList, 'Reader'>;
type Nav = NativeStackNavigationProp<LibraryStackParamList, 'Reader'>;

interface SyncPhrase {
  index: number;
  text: string;
  startTime: number;
  endTime: number;
  type?: 'text' | 'heading' | 'paragraph-break';
}

interface ApiFragment {
  id: string;
  startPhraseIndex: number;
  endPhraseIndex: number;
}

interface BookData {
  textFileUrl?: string;
  /** Signed, playable addresses. `audioStreamKey` is only the storage key. */
  audioStreamUrl?: string | null;
  audioFileUrl?: string | null;
}

const audioAddress = (book: BookData | null) => book?.audioStreamUrl ?? book?.audioFileUrl ?? null;

const PROGRESS_DEBOUNCE = 3000;
const VIEWABILITY = { itemVisiblePercentThreshold: 50 };
/** Attempts to reach a phrase the list has not laid out yet. */
const MAX_SCROLL_RETRIES = 8;

/** Where a listening session begins. Carried out once its source is ready. */
type Start = { target: NavigationTarget } | { seconds: number } | 'beginning';

// The local expo-av typings cover only part of the installed class.
const createMedia = createExpoMedia(() => new Audio.Sound() as unknown as SoundLike);

/** Another book is another reader: nothing of the previous one, text, place or player, carries over. */
export function ReaderScreen() {
  const { bookId, bookTitle } = useRoute<Route>().params;
  return <BookReader key={bookId} bookId={bookId} bookTitle={bookTitle} />;
}

export function BookReader({ bookId, bookTitle }: { bookId: string; bookTitle: string }) {
  const navigation = useNavigation<Nav>();

  const [phrases, setPhrases] = useState<SyncPhrase[]>([]);
  const [rawParagraphs, setRawParagraphs] = useState<string[]>([]);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const { t } = useTranslation();
  const [mode, setMode] = useState<ReadingMode>('text-only');
  const listening = mode !== 'text-only';
  /** Entering a listening mode: first asking where to start, then perhaps picking a phrase in the text. */
  const [entering, setEntering] = useState<{ mode: ReadingMode; step: 'ask' | 'pick' } | null>(null);
  const picking = entering?.step === 'pick';
  const [downloadOutdated, setDownloadOutdated] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [savedIndex, setSavedIndex] = useState(0);
  const [selectedPhrase, setSelectedPhrase] = useState<SyncPhrase | null>(null);
  const [savingFragment, setSavingFragment]   = useState(false);
  const [loading, setLoading]                  = useState(true);
  const [error, setError]                      = useState('');
  const [showClubPicker, setShowClubPicker]    = useState(false);
  const [clubPickerClubs, setClubPickerClubs]  = useState<ClubMember[]>([]);
  const [clubComment, setClubComment]          = useState('');
  const [postingClub, setPostingClub]          = useState(false);

  /** Whose reader this is, as long as it is open. Whatever it saves, however late, is theirs (SEC-01). */
  const [owner] = useState(openOwner);
  /**
   * The session this reader was opened in has ended or been replaced (SEC-01-I2). The reader is then closed for
   * good: nothing plays, nothing personal is shown, nothing can be done in it. A renewed token is the same session.
   */
  const [ended, setEnded] = useState(() => !owner.isCurrent());
  /** May this reader still act? False from the very moment its session ends, before anything is drawn again. */
  const alive = useCallback(() => owner.isCurrent(), [owner]);

  const listRef = useRef<FlatList>(null);
  const savedPhraseIds = useRef<Set<number>>(new Set());
  const lastScrolledIndex = useRef(-1);

  // Set by a phrase step so the list follows it even while paused.
  const followStep = useRef(false);
  /** Where the user is reading: what the server has, then whatever is reached during this visit. */
  const place = useRef<ReadingPlace | null>(null);
  /** A place was reached during this visit, so the one the text opened at no longer matters. */
  const [reached, setReached] = useState(false);

  const navigator = useMemo(() => createPhraseNavigator(phrases), [phrases]);
  const bundle = useMemo(() => playbackBundle(navigator, phrases), [navigator, phrases]);

  /**
   * The last confirmed audio position, apart from the reading place (D-3). It lasts for this visit
   * only: the server has nowhere to store it, and device-only storage would contradict other devices.
   */
  const heard = useRef<number | null>(null);
  const start = useRef<Start | null>(null);

  // ── Progress ──────────────────────────────────────────────────────────────
  const progress = useRef<ProgressSession | null>(null);
  useEffect(() => {
    const session = openProgress(bookId);
    progress.current = session;
    return session.close;
  }, [bookId]);

  /** The one way to save a reading position. The order of the calls is the order of the user's intents. */
  const trackProgress = useCallback((phraseIndex: number) => {
    place.current = { index: phraseIndex, source: bundle };
    setReached(true);
    progress.current?.record(phraseIndex, PROGRESS_DEBOUNCE);
  }, [bundle]);

  /** Reading at this position of the list: its canonical index is saved, whether or not it has audio (K-1). */
  const trackReading = useCallback((position: number): boolean => {
    const index = navigator.readingIndexAt(position);
    if (index !== null) trackProgress(index); // without a safe identity there is nothing to save
    return index !== null;
  }, [navigator, trackProgress]);

  // Only positions the controller vouches for arrive here. The endpoint stores one reading position,
  // so a position that may move only the audio has nowhere to go.
  const handleEligiblePosition = useCallback((position: EligiblePosition) => {
    if (position.phraseIndex !== null && position.streams.includes('reading')) trackProgress(position.phraseIndex);
  }, [trackProgress]);

  // ── Playback ──────────────────────────────────────────────────────────────
  const book = {
    hasText: phrases.length > 0 || rawParagraphs.length > 0,
    hasAudio: audioUrl !== null,
    hasSync: navigator.narratedPositions.length > 0,
  };
  const playback = useReaderPlayback({
    url: listening && !ended ? audioUrl : null, // the same player for both listening modes, none for reading or once closed
    bundle,
    navigator,
    mode,
    rate: speed,
    skipSeconds: TIME_SKIP_SECONDS,
    createMedia,
    refreshUrl: async () => {
      // A new address is asked for the owner of this reader only, and only while it is open.
      if (!alive()) throw new Error('reader closed');
      const account = await owner.account;
      // Bound to the owner: if somebody else is signed in by the time it is sent, it is not sent. An answer that
      // arrives after the end finds the player already destroyed.
      return audioAddress(await apiClient.get<BookData>(`/books/${bookId}`, account ? { account } : undefined)) as string;
    },
    onEligiblePosition: handleEligiblePosition,
  });
  const { snapshot } = playback;
  const current = useRef(playback);
  current.current = playback;

  // The moment the session ends, not at the next render: the player is destroyed and released, so that nothing on
  // its way can open another one; the reader is then drawn closed, without a source. What it had recorded stays
  // with its owner: the progress writer is bound to the session it was opened in.
  useEffect(() => owner.onEnd(() => {
    current.current.release();
    setEnded(true);
  }), [owner]);
  const activePhraseIndex = snapshot.highlight?.position ?? -1;
  const notice = noticeFor(snapshot);

  useEffect(() => {
    if (!listening) return;
    Audio.setAudioModeAsync({ playsInSilentModeIOS: true, staysActiveInBackground: true }).catch(() => {});
  }, [listening]);

  // The start the user chose, as soon as the source can go there. Nothing is heard before it lands.
  const begin = useCallback((): boolean => {
    const s = start.current;
    if (!s) return false;
    start.current = null;
    if (s === 'beginning') playback.playFromStart();
    else if ('target' in s) playback.goTo(s.target, true);
    else {
      playback.scrub(s.seconds);
      playback.play();
    }
    return true;
  }, [playback]);
  useEffect(() => {
    if (snapshot.sourceReady) begin();
  }, [snapshot.sourceReady, begin]);
  // Play after the source could not be opened at all still means the start that was chosen.
  const handlePlay = useCallback(() => {
    if (snapshot.state !== 'PLAYBACK_FAILED' || !begin()) playback.play();
  }, [snapshot.state, begin, playback]);

  // ── Scrolling ─────────────────────────────────────────────────────────────
  const scroll = useRef({ index: -1, viewPosition: 0, retries: 0 });
  const scrollToPhrase = useCallback((index: number, viewPosition: number) => {
    scroll.current = { index, viewPosition, retries: 0 };
    listRef.current?.scrollToIndex({ index, animated: true, viewPosition });
  }, []);
  // The list only knows the height of rows it has laid out. Get closer and try again.
  const handleScrollFailed = useCallback((info: { index: number; averageItemLength: number }) => {
    const s = scroll.current;
    if (s.index !== info.index || s.retries >= MAX_SCROLL_RETRIES) return;
    s.retries += 1;
    listRef.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: false });
    setTimeout(() => {
      if (scroll.current === s) listRef.current?.scrollToIndex({ index: s.index, animated: false, viewPosition: s.viewPosition });
    }, 100);
  }, []);

  // Scrolling by hand while reading moves the reading place, as on web. Automatic scrolling, and
  // looking for a phrase to start from, do not.
  const followsReading = useRef(false);
  followsReading.current = mode === 'text-only' && !entering && !selectionMode;
  const scrolledByHand = useRef(false);
  const handleScrollBegin = useRef(() => {
    scroll.current = { index: -1, viewPosition: 0, retries: 0 }; // the user's scroll wins
    scrolledByHand.current = followsReading.current;
  }).current;
  // The list accepts one handler for its whole life, while the map a place belongs to may still arrive.
  const track = useRef(trackReading);
  track.current = trackReading;
  const handleViewable = useRef(({ viewableItems }: { viewableItems: Array<{ index: number | null }> }) => {
    if (!scrolledByHand.current || !followsReading.current) return;
    viewableItems.some(({ index }) => index !== null && track.current(index)); // the first that can be a place
  }).current;

  // Auto-scroll to active phrase when audio is playing, or once after a phrase step
  useEffect(() => {
    if (mode !== 'hybrid' || !(snapshot.wantsPlay || followStep.current)) return;
    if (activePhraseIndex === lastScrolledIndex.current || activePhraseIndex < 0) return;
    followStep.current = false;
    lastScrolledIndex.current = activePhraseIndex;
    scrolledByHand.current = false;
    scrollToPhrase(activePhraseIndex, 0.4);
  }, [mode, snapshot.wantsPlay, activePhraseIndex, scrollToPhrase]);

  // Header options — re-runs whenever selectionMode toggles
  useEffect(() => {
    navigation.setOptions({
      title: bookTitle,
      headerRight: ended ? undefined : () => (
        <View style={styles.headerRight}>
          {mode !== 'audio-only' && <TouchableOpacity
            onPress={() => setSelectionMode((prev) => { if (prev) setSelectedIndices([]); return !prev; })}
            style={[styles.headerBtn, selectionMode && styles.headerBtnActive]}
            accessibilityLabel={t.reader.selectionMode}
          >
            <Text style={[styles.headerBtnText, selectionMode && styles.headerBtnTextActive]}>✎</Text>
          </TouchableOpacity>}
          <DownloadButton bookId={bookId} />
        </View>
      ),
    });
  }, [bookId, bookTitle, ended, mode, navigation, selectionMode, t]);

  useEffect(() => {
    // The copy is readable at once. Audio needs the network, and may have changed since the download.
    async function loadAudioForCopy(copy: SyncPhrase[]) {
      const [data, map] = await Promise.all([
        apiClient.get<BookData>(`/books/${bookId}`).catch(() => null),
        apiClient.get<{ phrases?: SyncPhrase[] }>(`/books/${bookId}/sync-map`).catch(() => null),
      ]);
      const url = audioAddress(data);
      if (!url) return;
      const current = map?.phrases?.length ? map.phrases : null;
      const same = current !== null && isSameText(copy, current);
      // Other text: its times belong to other phrases. Without times there is no synchronization.
      setPhrases(same ? current : copy.map((p) => ({ ...p, startTime: 0, endTime: 0 })));
      setDownloadOutdated(current !== null && !same);
      setAudioUrl(url);
    }

    // Opens the text at the saved place. The audio never goes there by itself, and nothing is written.
    function showSavedPlace(list: SyncPhrase[], response: unknown) {
      place.current = historicalPlace(response);
      setSavedIndex(textPosition(list, place.current) ?? 0);
    }

    async function loadContent() {
      // Check offline cache first
      const cached = await loadChapter(bookId, 0);
      if (cached?.phrases?.length) {
        const copy = cached.phrases as SyncPhrase[];
        setPhrases(copy);
        void loadAudioForCopy(copy);
        const saved = await apiClient.get(`/books/${bookId}/progress`).catch(() => null);
        const frags = await apiClient.get<ApiFragment[]>(`/books/${bookId}/fragments`).catch(() => []);
        showSavedPlace(copy, saved);
        savedPhraseIds.current = new Set((frags ?? []).map((f) => f.startPhraseIndex));
        return;
      }

      // Fetch from API
      const [book, syncMap, saved, frags] = await Promise.all([
        apiClient.get<BookData>(`/books/${bookId}`),
        apiClient.get<{ phrases?: SyncPhrase[] }>(`/books/${bookId}/sync-map`).catch(() => null),
        apiClient.get(`/books/${bookId}/progress`).catch(() => null),
        apiClient.get<ApiFragment[]>(`/books/${bookId}/fragments`).catch(() => []),
      ]);

      showSavedPlace(syncMap?.phrases ?? [], saved);
      savedPhraseIds.current = new Set((frags ?? []).map((f) => f.startPhraseIndex));

      const url = audioAddress(book);
      setAudioUrl(url);

      let paragraphs: string[] | null = [];
      if (syncMap?.phrases?.length) {
        setPhrases(syncMap.phrases);
        return;
      }
      if (book?.textFileUrl) {
        paragraphs = await fetch(book.textFileUrl)
          .then((r) => r.text())
          .then((txt) => txt.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean))
          .catch(() => null);
      }
      if (paragraphs?.length) setRawParagraphs(paragraphs);
      else if (url) setMode('audio-only'); // nothing to read, but the book can still be heard
      else setError(paragraphs ? t.reader.errorUnavailable : t.reader.errorText);
    }

    loadContent().catch(() => setError(t.reader.errorBook)).finally(() => setLoading(false));
  }, [bookId]);

  // Opening a book shows the saved place.
  useEffect(() => {
    if (savedIndex <= 0 || phrases.length === 0 || scrolledByHand.current) return undefined;
    const timer = setTimeout(() => scrollToPhrase(savedIndex, 0), 600);
    return () => clearTimeout(timer);
  }, [savedIndex, phrases, scrollToPhrase]);

  // ── Reading modes ─────────────────────────────────────────────────────────
  const readingPlace = navigator.resolveSavedIndex(place.current?.index);
  // A place from an earlier visit may mean another phrase by now: the question says so (PA-I1-01).
  const readingState = assessPlace(navigator, place.current, bundle);

  const listen = useCallback((next: ReadingMode, from: Start | null) => {
    start.current = from;
    lastScrolledIndex.current = -1;
    setEntering(null);
    setMode(next);
  }, []);

  const stopListening = useCallback(() => {
    // The last position really heard, or asked for and reached. A jump still under way is void (I-4).
    if (snapshot.state === 'ENDED') heard.current = null;
    else if (snapshot.legitimate !== null) heard.current = snapshot.legitimate;
    followStep.current = false;
    setMode('text-only');
    // Back to the phrase being narrated. Audio alone has not moved the text.
    if (mode === 'hybrid' && activePhraseIndex >= 0) setTimeout(() => scrollToPhrase(activePhraseIndex, 0.3), 300);
  }, [activePhraseIndex, mode, scrollToPhrase, snapshot]);

  const handleSelectMode = useCallback((next: ReadingMode) => {
    if (entering) {
      setEntering(null);
      if (next === mode) return;
    }
    if (next === mode || !isModeAvailable(next, book)) return;
    if (next === 'audio-only') {
      setSelectionMode(false);
      setSelectedIndices([]);
    }
    if (next === 'text-only') stopListening();
    else if (mode === 'text-only') {
      // Reading and listening have separate places, so the user says where to go on (D-3).
      const choices = startChoices(heard.current, readingState, book);
      if (choices.length > 1) setEntering({ mode: next, step: 'ask' });
      else listen(next, 'beginning');
    } else {
      followStep.current = next === 'hybrid'; // show the phrase being narrated, even while paused
      lastScrolledIndex.current = -1;
      setMode(next);
    }
  }, [book, entering, listen, mode, readingState, stopListening]);

  const handleChooseStart = useCallback((choice: StartChoice) => {
    if (!entering) return;
    if (choice === 'pick') {
      setSelectionMode(false);
      setSelectedIndices([]);
      setEntering({ mode: entering.mode, step: 'pick' });
    } else if (choice === 'reading') {
      if (readingPlace.kind === 'target') listen(entering.mode, { target: readingPlace.target });
    } else if (choice === 'heard' && heard.current !== null) listen(entering.mode, { seconds: heard.current });
    else listen(entering.mode, 'beginning');
  }, [entering, listen, readingPlace]);

  const handleOpenClubComment = useCallback(async () => {
    if (!alive()) return;
    try {
      const account = await owner.account;
      const memberships = await clubsApi.getMyClubs(account ? { account } : undefined);
      setClubPickerClubs(memberships as ClubMember[]);
      setShowClubPicker(true);
    } catch {}
  }, [alive, owner]);

  const handlePostClubComment = useCallback(async (clubId: string) => {
    if (!selectedPhrase || !clubComment.trim() || !alive()) return;
    setPostingClub(true);
    try {
      const account = await owner.account;
      await clubsApi.postDiscussion(clubId, bookId, selectedPhrase.index, clubComment.trim(), account ? { account } : undefined);
      setShowClubPicker(false);
      setClubComment('');
      setSelectedPhrase(null);
    } catch {}
    finally {
      setPostingClub(false);
    }
  }, [alive, bookId, clubComment, owner, selectedPhrase]);

  /** In the store of the owner of this reader, even if somebody else has signed in meanwhile. */
  const keepFragment = useCallback(async (fragment: Omit<OfflineFragment, 'bookId' | 'chapterIndex' | 'createdAt'>) => {
    const account = await owner.account;
    const entry = { ...fragment, bookId, chapterIndex: 0, createdAt: Date.now() };
    await (account ? saveFragment(account, entry) : keepUnownedFragment(entry));
  }, [bookId, owner]);

  const createFragment = useCallback(async (body: object) => {
    const account = await owner.account;
    return apiClient.post<{ id: string }>(`/books/${bookId}/fragments`, body, account ? { account } : undefined);
  }, [bookId, owner]);

  // A fragment asked for while the reader was open is its owner's, even if it lands after the session ended.
  const handleSaveFragment = useCallback(async () => {
    if (!selectedPhrase || !alive()) return;
    setSavingFragment(true);
    const text = selectedPhrase.text;
    const idx = selectedPhrase.index;
    try {
      const res = await createFragment({ text, startPhraseIndex: idx, endPhraseIndex: idx });
      savedPhraseIds.current.add(idx);
      await keepFragment({ localId: res.id, serverId: res.id, text, synced: true });
    } catch {
      savedPhraseIds.current.add(idx);
      await keepFragment({ localId: newLocalId(), text, synced: false }).catch(() => {});
    } finally {
      setSavingFragment(false);
      setSelectedPhrase(null);
    }
  }, [alive, createFragment, keepFragment, selectedPhrase]);

  const handleSaveSelection = useCallback(async () => {
    const source = phrases.length > 0
      ? phrases
      : rawParagraphs.map((text, index) => ({ index, text, type: 'text' as const }));
    const frag = buildFragmentFromSelection(source, selectedIndices);
    if (!frag || !alive()) return;
    setSavingFragment(true);
    const body = { text: frag.text, startPhraseIndex: frag.startPhraseIndex, endPhraseIndex: frag.endPhraseIndex };
    try {
      const res = await createFragment(body);
      selectedIndices.forEach((i) => savedPhraseIds.current.add(i));
      await keepFragment({ localId: res.id, serverId: res.id, text: frag.text, synced: true });
    } catch {
      selectedIndices.forEach((i) => savedPhraseIds.current.add(i));
      await keepFragment({ localId: newLocalId(), text: frag.text, synced: false }).catch(() => {});
    } finally {
      setSavingFragment(false);
      setSelectedIndices([]);
      setSelectionMode(false);
    }
  }, [alive, createFragment, keepFragment, phrases, rawParagraphs, selectedIndices]);

  const handlePhrasePress = useCallback((item: SyncPhrase, position: number) => {
    if (mode === 'text-only' && !picking) {
      scrolledByHand.current = false;
      trackReading(position);
      return;
    }
    // Here reading follows the audio: the place is saved once the audio has really got there.
    const outcome = navigator.resolveSelection(position);
    if (outcome.kind !== 'target') return; // while picking: keep waiting for another phrase
    if (entering) listen(entering.mode, { target: outcome.target });
    else playback.goTo(outcome.target, false);
  }, [entering, listen, mode, picking, playback, navigator, trackReading]);

  const handleStep = useCallback((direction: NavigationDirection) => {
    followStep.current = true;
    playback.step(direction);
  }, [playback]);

  const renderPhrase = useCallback(({ item, index }: { item: SyncPhrase; index: number }) => {
    if (item.type === 'paragraph-break') return <View style={styles.gap} />;
    const isHeading = item.type === 'heading';
    const isSaved = savedPhraseIds.current.has(item.index);
    const isActive = mode === 'hybrid' && activePhraseIndex === index; // array position, not item.index
    const textStyle = [
      styles.phrase,
      isHeading && styles.heading,
      isSaved && styles.saved,
      isActive && styles.active,
    ];
    if (selectionMode) {
      if (isHeading) return <Text style={textStyle}>{item.text}</Text>;
      const isSelected = selectedIndices.includes(item.index);
      return (
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={() => setSelectedIndices((s) => toggleSelection(s, item.index))}
        >
          <Text style={[textStyle, isSelected && styles.selecting]}>{item.text}</Text>
        </TouchableOpacity>
      );
    }
    return (
      <TouchableOpacity
        activeOpacity={0.7}
        onPress={() => handlePhrasePress(item, index)}
        onLongPress={() => { if (!isHeading) setSelectedPhrase(item); }}
        delayLongPress={400}
      >
        <Text style={textStyle}>{item.text}</Text>
      </TouchableOpacity>
    );
  }, [mode, activePhraseIndex, handlePhrasePress, selectionMode, selectedIndices]);

  const renderParagraph = useCallback(({ item, index }: { item: string; index: number }) => {
    if (selectionMode) {
      const isSelected = selectedIndices.includes(index);
      return (
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={() => setSelectedIndices((s) => toggleSelection(s, index))}
        >
          <Text style={[styles.phrase, styles.gap, isSelected && styles.selecting]}>{item}</Text>
        </TouchableOpacity>
      );
    }
    return (
      <TouchableOpacity
        activeOpacity={0.7}
        onLongPress={() => setSelectedPhrase({ index, text: item, startTime: 0, endTime: 0, type: 'text' })}
        delayLongPress={400}
      >
        <Text style={[styles.phrase, styles.gap]}>{item}</Text>
      </TouchableOpacity>
    );
  }, [selectionMode, selectedIndices]);

  if (ended) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText} accessibilityLiveRegion="polite">{t.reader.sessionEnded}</Text>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Text style={styles.backBtnText}>{t.reader.back}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (loading) return <View style={styles.center}><ActivityIndicator size="large" color="#4F46E5" /></View>;

  if (error) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>{error}</Text>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Text style={styles.backBtnText}>{t.reader.back}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const excerpt = readingPlace.kind === 'target' ? phrases[readingPlace.target.position].text : null;

  return (
    <SafeAreaView style={styles.container}>
      {book.hasAudio && <ReadingModeTabs mode={entering?.mode ?? mode} book={book} onSelect={handleSelectMode} />}
      {picking && (
        <View style={[styles.selectionBanner, styles.pickBanner]}>
          <Text style={[styles.selectionBannerText, styles.pickText]} accessibilityLiveRegion="polite">{t.reader.start.pickBanner}</Text>
          <TouchableOpacity onPress={() => setEntering(null)} accessibilityRole="button" style={styles.pickCancel}>
            <Text style={styles.pickCancelText}>{t.reader.cancel}</Text>
          </TouchableOpacity>
        </View>
      )}
      {mode === 'text-only' && !entering && !reached && textPlaceUnconfirmed(phrases, place.current, bundle) && (
        <View style={[styles.selectionBanner, styles.unconfirmed]}>
          <Text style={[styles.selectionBannerText, styles.unconfirmedText]} accessibilityLiveRegion="polite">{t.reader.textPlaceUnconfirmed}</Text>
        </View>
      )}
      {selectionMode && (
        <View style={styles.selectionBanner}>
          <Text style={styles.selectionBannerText}>✎  {t.reader.selectionModeHint}</Text>
        </View>
      )}
      <View style={styles.body}>
      {/* Audio only covers the text instead of removing it, so the text keeps its exact place. */}
      <View
        style={styles.body}
        accessibilityElementsHidden={mode === 'audio-only'}
        importantForAccessibility={mode === 'audio-only' ? 'no-hide-descendants' : 'auto'}
      >
      {phrases.length > 0 ? (
        <FlatList
          ref={listRef}
          data={phrases}
          keyExtractor={(item) => String(item.index)}
          renderItem={renderPhrase}
          extraData={[mode, activePhraseIndex, selectionMode, picking]}
          contentContainerStyle={styles.content}
          onScrollToIndexFailed={handleScrollFailed}
          onScrollBeginDrag={handleScrollBegin}
          onViewableItemsChanged={handleViewable}
          viewabilityConfig={VIEWABILITY}
        />
      ) : (
        <FlatList
          data={rawParagraphs}
          keyExtractor={(_, i) => String(i)}
          renderItem={renderParagraph}
          contentContainerStyle={styles.content}
        />
      )}
      </View>
      {mode === 'audio-only' && (
        <View style={styles.audioOnly}>
          <View style={styles.audioArt} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Text style={styles.audioArtIcon}>🎧</Text>
          </View>
          <Text style={styles.audioTitle} accessibilityRole="header">{bookTitle}</Text>
        </View>
      )}
      </View>

      <StartListeningSheet
        visible={entering?.step === 'ask'}
        choices={startChoices(heard.current, readingState, book)}
        heardSeconds={heard.current}
        readingExcerpt={excerpt}
        needsReview={readingState === 'unverified'}
        onChoose={handleChooseStart}
        onCancel={() => setEntering(null)}
      />

      {/* Audio player bar */}
      {listening && (
        <AudioPlayerBar
          isLoaded={snapshot.sourceReady || snapshot.state === 'PLAYBACK_FAILED'}
          isLoading={snapshot.state === 'LOADING'}
          isPlaying={snapshot.wantsPlay}
          position={snapshot.pendingTarget ?? snapshot.enginePosition ?? 0}
          duration={snapshot.durationSeconds}
          speed={speed}
          message={
            notice === 'failed' ? t.reader.playbackFailed
            : snapshot.playBlocked ? t.reader.playBlocked // the one message that asks for something now
            : notice === 'seek-failed' ? t.reader.startFailed
            : notice === 'position-lost' ? (mode === 'hybrid' ? t.reader.positionLost : t.reader.seekFailed)
            : downloadOutdated ? t.reader.downloadOutdated
            : notice === 'no-sync' ? t.reader.noSyncWarning
            : null
          }
          transport={controlsFor(navigator, mode, snapshot)}
          onPlay={handlePlay}
          onPause={playback.pause}
          onSkipBack={() => handleStep(-1)}
          onSkipForward={() => handleStep(1)}
          onSeek={playback.scrub}
          onSetSpeed={setSpeed}
          onClose={book.hasText ? stopListening : undefined}
        />
      )}

      {/* Multi-phrase selection bar — replaces the OS selection menu */}
      {selectionMode && selectedIndices.length > 0 && (
        <View style={styles.selectionBar}>
          <View style={styles.selectionCount}>
            <Text style={styles.selectionCountText}>{selectedIndices.length}</Text>
          </View>
          <TouchableOpacity
            style={[styles.selectionSaveBtn, savingFragment && styles.saveBtnOff]}
            onPress={handleSaveSelection}
            disabled={savingFragment}
          >
            {savingFragment
              ? <ActivityIndicator color="#fff" size="small" />
              : <Text style={styles.saveBtnText}>{t.reader.saveFragment}</Text>}
          </TouchableOpacity>
          <TouchableOpacity style={styles.selectionClearBtn} onPress={() => setSelectedIndices([])}>
            <Text style={styles.selectionClearText}>{t.reader.cancel}</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Fragment save modal */}
      <Modal
        visible={selectedPhrase !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedPhrase(null)}
      >
        <TouchableOpacity style={styles.overlay} onPress={() => setSelectedPhrase(null)} activeOpacity={1}>
          <View style={styles.sheet}>
            <View style={styles.handle} />
            <Text style={styles.sheetExcerpt} numberOfLines={3}>{selectedPhrase?.text}</Text>
            <TouchableOpacity
              style={[styles.saveBtn, savingFragment && styles.saveBtnOff]}
              onPress={handleSaveFragment}
              disabled={savingFragment}
            >
              {savingFragment
                ? <ActivityIndicator color="#fff" size="small" />
                : <Text style={styles.saveBtnText}>{t.reader.saveFragment}</Text>}
            </TouchableOpacity>
            <TouchableOpacity style={styles.clubBtn} onPress={handleOpenClubComment}>
              <Text style={styles.clubBtnText}>👥  {t.clubs.commentInClub}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.cancelBtn} onPress={() => setSelectedPhrase(null)}>
              <Text style={styles.cancelBtnText}>{t.reader.cancel}</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Club picker + comment modal */}
      <Modal
        visible={showClubPicker}
        transparent
        animationType="slide"
        onRequestClose={() => { setShowClubPicker(false); setClubComment(''); }}
      >
        <TouchableOpacity
          style={styles.overlay}
          onPress={() => { setShowClubPicker(false); setClubComment(''); }}
          activeOpacity={1}
        >
          <View style={styles.sheet}>
            <View style={styles.handle} />
            <Text style={styles.sheetExcerpt} numberOfLines={2}>{selectedPhrase?.text}</Text>
            <TextInput
              style={styles.clubCommentInput}
              value={clubComment}
              onChangeText={setClubComment}
              placeholder={t.clubs.discussion.placeholder}
              placeholderTextColor="#9CA3AF"
              multiline
              maxLength={2000}
            />
            {clubPickerClubs.length === 0 ? (
              <Text style={styles.cancelBtnText}>{t.clubs.noClubs}</Text>
            ) : (
              clubPickerClubs.map((m: any) => {
                const club = m.club ?? m;
                return (
                  <TouchableOpacity
                    key={club.id ?? m.clubId}
                    style={[styles.saveBtn, { marginBottom: 8 }, (!clubComment.trim() || postingClub) && styles.saveBtnOff]}
                    onPress={() => handlePostClubComment(club.id ?? m.clubId)}
                    disabled={!clubComment.trim() || postingClub}
                  >
                    {postingClub
                      ? <ActivityIndicator color="#fff" size="small" />
                      : <Text style={styles.saveBtnText}>→ {club.name}</Text>}
                  </TouchableOpacity>
                );
              })
            )}
            <TouchableOpacity style={styles.cancelBtn} onPress={() => { setShowClubPicker(false); setClubComment(''); }}>
              <Text style={styles.cancelBtnText}>{t.reader.cancel}</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container:         { flex: 1, backgroundColor: '#fff' },
  center:            { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  content:           { padding: 20, paddingBottom: 60 },
  body:              { flex: 1 },
  audioOnly:         { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', padding: 24 },
  audioArt:          { width: 144, height: 144, borderRadius: 28, backgroundColor: '#0D1B2A', alignItems: 'center', justifyContent: 'center', marginBottom: 24 },
  audioArtIcon:      { fontSize: 64 },
  audioTitle:        { fontSize: 20, fontWeight: '700', color: '#0D1B2A', textAlign: 'center' },
  pickBanner:        { flexDirection: 'row', alignItems: 'center' },
  pickText:          { flex: 1, textAlign: 'left' },
  pickCancel:        { paddingVertical: 10, paddingLeft: 16 },
  pickCancelText:    { fontSize: 14, fontWeight: '600', color: '#4F46E5' },
  phrase:            { fontSize: 17, lineHeight: 28, color: '#1F2937', marginBottom: 2 },
  heading:           { fontSize: 20, fontWeight: '700', color: '#0D1B2A', marginTop: 20, marginBottom: 4 },
  saved:             { backgroundColor: '#EDE9FE' },
  active:            { backgroundColor: '#DBEAFE', borderRadius: 4 },
  selecting:         { backgroundColor: '#C7D2FE', borderRadius: 4 },
  selectionBar:      { position: 'absolute', left: 16, right: 16, bottom: 24, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#0D1B2A', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 6 },
  selectionCount:    { minWidth: 28, height: 28, borderRadius: 14, backgroundColor: '#4F46E5', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  selectionCountText:{ color: '#fff', fontSize: 14, fontWeight: '700' },
  selectionSaveBtn:  { flex: 1, backgroundColor: '#4F46E5', borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
  selectionClearBtn: { paddingHorizontal: 8, paddingVertical: 12 },
  selectionClearText:{ color: '#9CA3AF', fontSize: 14, fontWeight: '600' },
  gap:               { marginBottom: 16 },
  errorText:         { fontSize: 15, color: '#EF4444', textAlign: 'center', marginBottom: 16 },
  backBtn:           { paddingHorizontal: 20, paddingVertical: 10 },
  backBtnText:       { color: '#4F46E5', fontSize: 16, fontWeight: '600' },
  headerRight:       { flexDirection: 'row', alignItems: 'center', gap: 4, marginRight: 4 },
  headerBtn:         { padding: 7, borderRadius: 8 },
  headerBtnActive:   { backgroundColor: '#4F46E5' },
  headerBtnText:     { fontSize: 18, color: '#374151' },
  headerBtnTextActive: { color: '#fff' },
  selectionBanner:   { backgroundColor: '#EEF2FF', paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#C7D2FE' },
  unconfirmed:       { backgroundColor: '#FEF3C7', borderBottomColor: '#FDE68A' },
  unconfirmedText:   { color: '#92400E' },
  selectionBannerText: { fontSize: 13, color: '#4338CA', textAlign: 'center' },
  overlay:           { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet:             { backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 24, paddingBottom: 40 },
  handle:            { width: 40, height: 4, backgroundColor: '#E5E7EB', borderRadius: 2, alignSelf: 'center', marginBottom: 20 },
  sheetExcerpt:      { fontSize: 14, color: '#374151', lineHeight: 22, marginBottom: 20, fontStyle: 'italic' },
  saveBtn:           { backgroundColor: '#4F46E5', borderRadius: 10, paddingVertical: 14, alignItems: 'center', marginBottom: 10 },
  saveBtnOff:        { opacity: 0.6 },
  saveBtnText:       { color: '#fff', fontSize: 16, fontWeight: '600' },
  cancelBtn:         { paddingVertical: 12, alignItems: 'center' },
  cancelBtnText:     { color: '#6B7280', fontSize: 15 },
  clubBtn:           { backgroundColor: '#EEF2FF', borderRadius: 10, paddingVertical: 14, alignItems: 'center', marginBottom: 10 },
  clubBtnText:       { color: '#4F46E5', fontSize: 15, fontWeight: '600' },
  clubCommentInput:  { backgroundColor: '#F3F4F6', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10, fontSize: 14, color: '#111827', minHeight: 70, marginBottom: 14, textAlignVertical: 'top' },
});
