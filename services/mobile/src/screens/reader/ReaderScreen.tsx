import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, FlatList, Modal, SafeAreaView,
  StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { useRoute, useNavigation, RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Audio } from 'expo-av';
import { apiClient } from '../../api/client';
import { clubsApi, ClubMember } from '../../api/clubs';
import { AudioPlayerBar } from '../../components/AudioPlayerBar';
import { DownloadButton } from '../../components/DownloadButton';
import { useTranslation } from '../../i18n';
import { saveFragment } from '../../offline/fragment-storage';
import { toggleSelection, buildFragmentFromSelection } from '../../lib/fragment-selection';
import { createPhraseNavigator, NavigationDirection } from '../../lib/phrase-navigation';
import { readingModeFor, TIME_SKIP_SECONDS } from '../../lib/reader-mode';
import type { EligiblePosition } from '../../lib/playback/contracts';
import { createExpoMedia, SoundLike } from '../../lib/playback/expo-av-adapter';
import { assessSavedPlace, controlsFor, noticeFor, playbackBundle } from '../../lib/playback/reader-playback';
import { useReaderPlayback } from '../../lib/playback/use-reader-playback';
import { markProgressSynced, saveProgress } from '../../offline/progress-storage';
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

interface SavedProgress {
  phraseIndex?: number;
  updatedAt?: string;
}

const PROGRESS_DEBOUNCE = 3000;

// The local expo-av typings cover only part of the installed class.
const createMedia = createExpoMedia(() => new Audio.Sound() as unknown as SoundLike);

export function ReaderScreen() {
  const route = useRoute<Route>();
  const navigation = useNavigation<Nav>();
  const { bookId, bookTitle } = route.params;

  const [phrases, setPhrases] = useState<SyncPhrase[]>([]);
  const [rawParagraphs, setRawParagraphs] = useState<string[]>([]);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const { t } = useTranslation();
  const [audioMode, setAudioMode] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [mapUpdatedAt, setMapUpdatedAt] = useState<string | null>(null);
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

  const listRef = useRef<FlatList>(null);
  const progressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedPhraseIds = useRef<Set<number>>(new Set());
  const lastScrolledIndex = useRef(-1);

  // Set by a phrase step so the list follows it even while paused.
  const followStep = useRef(false);
  /** Where to start listening: the saved place, then whatever is saved during this visit. */
  const place = useRef<{ index: number; savedAt: string | null }>({ index: 0, savedAt: null });

  // ── Progress ──────────────────────────────────────────────────────────────
  const latestWrite = useRef(0);
  const trackProgress = useCallback((phraseIndex: number) => {
    place.current = { index: phraseIndex, savedAt: 'this-visit' };
    if (progressTimer.current) return; // it will save the latest place; short phrases must not postpone it for ever
    progressTimer.current = setTimeout(() => {
      progressTimer.current = null;
      const { index } = place.current;
      const write = ++latestWrite.current;
      const stored = saveProgress({ bookId, chapterIndex: 0, phraseIndex: index, updatedAt: Date.now(), synced: false }).catch(() => {});
      // Once the server has it, the offline queue must not send it again: after a later reconnection
      // it would overwrite newer progress made on another device.
      apiClient.post(`/books/${bookId}/progress`, { phraseIndex: index })
        .then(() => stored)
        .then(() => (write === latestWrite.current ? markProgressSynced(bookId) : undefined))
        .catch(() => {});
    }, PROGRESS_DEBOUNCE);
  }, [bookId]);

  // Only positions the controller vouches for arrive here. The endpoint stores one reading position,
  // so a position that may move only the audio has nowhere to go.
  const handleEligiblePosition = useCallback((position: EligiblePosition) => {
    if (position.phraseIndex !== null && position.streams.includes('reading')) trackProgress(position.phraseIndex);
  }, [trackProgress]);

  // ── Playback ──────────────────────────────────────────────────────────────
  const navigator = useMemo(() => createPhraseNavigator(phrases), [phrases]);
  const bundle = useMemo(() => playbackBundle(navigator, phrases), [navigator, phrases]);
  const readingMode = readingModeFor(audioMode);
  const playback = useReaderPlayback({
    url: audioMode ? audioUrl : null,
    bundle,
    navigator,
    mode: readingMode,
    rate: speed,
    skipSeconds: TIME_SKIP_SECONDS,
    createMedia,
    refreshUrl: async () => {
      const book = await apiClient.get<BookData>(`/books/${bookId}`);
      return audioAddress(book) as string;
    },
    onEligiblePosition: handleEligiblePosition,
  });
  const { snapshot } = playback;
  const activePhraseIndex = snapshot.highlight?.position ?? -1;
  const notice = noticeFor(snapshot);

  useEffect(() => {
    if (!audioMode) return;
    Audio.setAudioModeAsync({ playsInSilentModeIOS: true, staysActiveInBackground: true }).catch(() => {});
  }, [audioMode]);

  // Auto-scroll to active phrase when audio is playing, or once after a phrase step
  useEffect(() => {
    if (!audioMode || !(snapshot.wantsPlay || followStep.current)) return;
    if (activePhraseIndex === lastScrolledIndex.current || activePhraseIndex < 0) return;
    followStep.current = false;
    lastScrolledIndex.current = activePhraseIndex;
    listRef.current?.scrollToIndex({ index: activePhraseIndex, animated: true, viewPosition: 0.4 });
  }, [audioMode, snapshot.wantsPlay, activePhraseIndex]);

  // Header options — re-runs whenever selectionMode toggles
  useEffect(() => {
    navigation.setOptions({
      title: bookTitle,
      headerRight: () => (
        <View style={styles.headerRight}>
          <TouchableOpacity
            onPress={() => setSelectionMode((prev) => { if (prev) setSelectedIndices([]); return !prev; })}
            style={[styles.headerBtn, selectionMode && styles.headerBtnActive]}
            accessibilityLabel={t.reader.selectionMode}
          >
            <Text style={[styles.headerBtnText, selectionMode && styles.headerBtnTextActive]}>✎</Text>
          </TouchableOpacity>
          <DownloadButton bookId={bookId} />
        </View>
      ),
    });
  }, [bookId, bookTitle, navigation, selectionMode, t]);

  useEffect(() => {
    async function loadContent() {
      // Check offline cache first
      const cached = await loadChapter(bookId, 0);
      if (cached?.phrases?.length) {
        setPhrases(cached.phrases as SyncPhrase[]);
        const progress = await apiClient.get<SavedProgress>(`/books/${bookId}/progress`).catch(() => null);
        const frags = await apiClient.get<ApiFragment[]>(`/books/${bookId}/fragments`).catch(() => []);
        setSavedIndex(progress?.phraseIndex ?? 0);
        place.current = { index: progress?.phraseIndex ?? 0, savedAt: progress?.updatedAt ?? null };
        savedPhraseIds.current = new Set((frags ?? []).map((f) => f.startPhraseIndex));
        return;
      }

      // Fetch from API
      const [book, syncMap, progress, frags] = await Promise.all([
        apiClient.get<BookData>(`/books/${bookId}`),
        apiClient.get<{ phrases?: SyncPhrase[]; updatedAt?: string }>(`/books/${bookId}/sync-map`).catch(() => null),
        apiClient.get<SavedProgress>(`/books/${bookId}/progress`).catch(() => null),
        apiClient.get<ApiFragment[]>(`/books/${bookId}/fragments`).catch(() => []),
      ]);

      setSavedIndex(progress?.phraseIndex ?? 0);
      place.current = { index: progress?.phraseIndex ?? 0, savedAt: progress?.updatedAt ?? null };
      setMapUpdatedAt(syncMap?.updatedAt ?? null);
      savedPhraseIds.current = new Set((frags ?? []).map((f) => f.startPhraseIndex));

      setAudioUrl(audioAddress(book));

      if (syncMap?.phrases?.length) {
        setPhrases(syncMap.phrases);
      } else if (book?.textFileUrl) {
        fetch(book.textFileUrl)
          .then((r) => r.text())
          .then((txt) => setRawParagraphs(txt.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)))
          .catch(() => setError(t.reader.errorText));
      } else {
        setError(t.reader.errorUnavailable);
      }
    }

    loadContent().catch(() => setError(t.reader.errorBook)).finally(() => setLoading(false));
  }, [bookId]);

  useEffect(() => {
    if (savedIndex > 0 && phrases.length > 0 && !audioMode) {
      const idx = Math.min(savedIndex, phrases.length - 1);
      setTimeout(() => listRef.current?.scrollToIndex({ index: idx, animated: true }), 600);
    }
  }, [savedIndex, phrases, audioMode]);

  // Opening the player starts where the user was, once. If the map changed since that place was saved,
  // nobody can say it is still the same phrase: leave it to the user.
  const [needsReview, setNeedsReview] = useState(false);
  useEffect(() => {
    followStep.current = false;
    setNeedsReview(false);
    if (!audioMode) return;
    const { index, savedAt } = place.current;
    const saved = assessSavedPlace(navigator, index, savedAt, mapUpdatedAt);
    if (saved === 'review') setNeedsReview(true);
    const outcome = navigator.resolveSavedIndex(index);
    if (saved === 'ready' && outcome.kind === 'target') playback.goTo(outcome.target, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opening
  }, [audioMode]);

  const handleOpenClubComment = useCallback(async () => {
    try {
      const memberships = await clubsApi.getMyClubs();
      setClubPickerClubs(memberships as ClubMember[]);
      setShowClubPicker(true);
    } catch {}
  }, []);

  const handlePostClubComment = useCallback(async (clubId: string) => {
    if (!selectedPhrase || !clubComment.trim()) return;
    setPostingClub(true);
    try {
      await clubsApi.postDiscussion(clubId, bookId, selectedPhrase.index, clubComment.trim());
      setShowClubPicker(false);
      setClubComment('');
      setSelectedPhrase(null);
    } catch {}
    finally {
      setPostingClub(false);
    }
  }, [bookId, clubComment, selectedPhrase]);

  const handleSaveFragment = useCallback(async () => {
    if (!selectedPhrase) return;
    setSavingFragment(true);
    const text = selectedPhrase.text;
    const idx = selectedPhrase.index;
    try {
      const res = await apiClient.post<{ id: string }>(`/books/${bookId}/fragments`, {
        text, startPhraseIndex: idx, endPhraseIndex: idx,
      });
      savedPhraseIds.current.add(idx);
      await saveFragment({ localId: res.id, serverId: res.id, bookId, text, chapterIndex: 0, createdAt: Date.now(), synced: true });
    } catch {
      const localId = `local_${Date.now()}`;
      savedPhraseIds.current.add(idx);
      await saveFragment({ localId, bookId, text, chapterIndex: 0, createdAt: Date.now(), synced: false }).catch(() => {});
    } finally {
      setSavingFragment(false);
      setSelectedPhrase(null);
    }
  }, [bookId, selectedPhrase]);

  const handleSaveSelection = useCallback(async () => {
    const source = phrases.length > 0
      ? phrases
      : rawParagraphs.map((text, index) => ({ index, text, type: 'text' as const }));
    const frag = buildFragmentFromSelection(source, selectedIndices);
    if (!frag) return;
    setSavingFragment(true);
    const body = { text: frag.text, startPhraseIndex: frag.startPhraseIndex, endPhraseIndex: frag.endPhraseIndex };
    try {
      const res = await apiClient.post<{ id: string }>(`/books/${bookId}/fragments`, body);
      selectedIndices.forEach((i) => savedPhraseIds.current.add(i));
      await saveFragment({ localId: res.id, serverId: res.id, bookId, text: frag.text, chapterIndex: 0, createdAt: Date.now(), synced: true });
    } catch {
      const localId = `local_${Date.now()}`;
      selectedIndices.forEach((i) => savedPhraseIds.current.add(i));
      await saveFragment({ localId, bookId, text: frag.text, chapterIndex: 0, createdAt: Date.now(), synced: false }).catch(() => {});
    } finally {
      setSavingFragment(false);
      setSelectedIndices([]);
      setSelectionMode(false);
    }
  }, [bookId, phrases, rawParagraphs, selectedIndices]);

  const handlePhrasePress = useCallback((item: SyncPhrase, position: number) => {
    if (!audioMode) {
      trackProgress(item.index);
      return;
    }
    // Here reading follows the audio: the place is saved once the audio has really got there.
    const outcome = navigator.resolveSelection(position);
    if (outcome.kind !== 'target') return;
    setNeedsReview(false);
    playback.goTo(outcome.target, false);
  }, [audioMode, playback, navigator, trackProgress]);

  const handleStep = useCallback((direction: NavigationDirection) => {
    followStep.current = true;
    playback.step(direction);
  }, [playback]);

  const renderPhrase = useCallback(({ item, index }: { item: SyncPhrase; index: number }) => {
    if (item.type === 'paragraph-break') return <View style={styles.gap} />;
    const isHeading = item.type === 'heading';
    const isSaved = savedPhraseIds.current.has(item.index);
    const isActive = audioMode && activePhraseIndex === index; // array position, not item.index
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
  }, [audioMode, activePhraseIndex, handlePhrasePress, selectionMode, selectedIndices]);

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

  return (
    <SafeAreaView style={styles.container}>
      {selectionMode && (
        <View style={styles.selectionBanner}>
          <Text style={styles.selectionBannerText}>✎  {t.reader.selectionModeHint}</Text>
        </View>
      )}
      {phrases.length > 0 ? (
        <FlatList
          ref={listRef}
          data={phrases}
          keyExtractor={(item) => String(item.index)}
          renderItem={renderPhrase}
          extraData={[audioMode, activePhraseIndex, selectionMode]}
          contentContainerStyle={[styles.content, audioMode && styles.contentWithPlayer]}
          onScrollToIndexFailed={() => {}}
        />
      ) : (
        <FlatList
          data={rawParagraphs}
          keyExtractor={(_, i) => String(i)}
          renderItem={renderParagraph}
          contentContainerStyle={[styles.content, audioMode && styles.contentWithPlayer]}
        />
      )}

      {/* Audio mode FAB — only shown when audio is available */}
      {audioUrl && !audioMode && (
        <TouchableOpacity
          style={styles.fab}
          onPress={() => setAudioMode(true)}
          accessibilityLabel={t.reader.audioMode}
        >
          <Text style={styles.fabText}>🎧</Text>
        </TouchableOpacity>
      )}

      {/* Audio player bar */}
      {audioMode && (
        <AudioPlayerBar
          isLoaded={snapshot.sourceReady || snapshot.state === 'PLAYBACK_FAILED'}
          isLoading={snapshot.state === 'LOADING'}
          isPlaying={snapshot.wantsPlay}
          position={snapshot.pendingTarget ?? snapshot.enginePosition ?? 0}
          duration={snapshot.durationSeconds}
          speed={speed}
          message={
            notice === 'failed' ? t.reader.playbackFailed
            : notice === 'position-lost' ? t.reader.positionLost
            : notice === 'no-sync' ? t.reader.noSyncWarning
            : needsReview ? t.reader.placeNeedsReview
            : snapshot.playBlocked ? t.reader.playBlocked
            : null
          }
          transport={controlsFor(navigator, readingMode, snapshot)}
          onPlay={playback.play}
          onPause={playback.pause}
          onSkipBack={() => handleStep(-1)}
          onSkipForward={() => handleStep(1)}
          onSeek={playback.scrub}
          onSetSpeed={setSpeed}
          onClose={() => {
            // Capture where narration is BEFORE tearing down the audio hook, then
            // return the reader to that phrase — otherwise the list stays wherever
            // it happened to be (paused, manually scrolled, or reflowed when the
            // player bar's padding is removed).
            const idx = activePhraseIndex;
            setAudioMode(false);
            if (idx > 0 && idx < phrases.length) {
              lastScrolledIndex.current = -1; // let the next audio session re-scroll
              setTimeout(
                () => listRef.current?.scrollToIndex({ index: idx, animated: true, viewPosition: 0.3 }),
                300,
              );
            }
          }}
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
  contentWithPlayer: { paddingBottom: 120 },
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
  fab:               { position: 'absolute', bottom: 24, right: 20, width: 56, height: 56, borderRadius: 28, backgroundColor: '#0D1B2A', alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.25, shadowRadius: 4, elevation: 5 },
  fabText:           { fontSize: 24 },
  headerRight:       { flexDirection: 'row', alignItems: 'center', gap: 4, marginRight: 4 },
  headerBtn:         { padding: 7, borderRadius: 8 },
  headerBtnActive:   { backgroundColor: '#4F46E5' },
  headerBtnText:     { fontSize: 18, color: '#374151' },
  headerBtnTextActive: { color: '#fff' },
  selectionBanner:   { backgroundColor: '#EEF2FF', paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#C7D2FE' },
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
