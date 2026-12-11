import React, { useState } from 'react';
import {
  ActivityIndicator, StyleSheet, Text,
  TouchableOpacity, View,
} from 'react-native';
import { useTranslation } from '../i18n';
import { formatTime } from '../lib/format-time';
import type { TransportControls } from '../lib/reader-navigation';
import { TIME_SKIP_SECONDS } from '../lib/reader-mode';

const SPEEDS = [0.75, 1.0, 1.25, 1.5, 2.0];

interface Props {
  isLoaded: boolean;
  isLoading: boolean;
  isPlaying: boolean;
  position: number;
  duration: number;
  speed: number;
  /** A notice or an error for the user, already translated. */
  message: string | null;
  /** What the two skip buttons do, and which are enabled. */
  transport: TransportControls;
  onPlay: () => void;
  onPause: () => void;
  onSkipBack: () => void;
  onSkipForward: () => void;
  onSeek: (secs: number) => void;
  onSetSpeed: (rate: number) => void;
  /** Absent when there is no text to go back to. */
  onClose?: () => void;
}

export function AudioPlayerBar({
  isLoaded, isLoading, isPlaying,
  position, duration, speed, message, transport,
  onPlay, onPause, onSkipBack, onSkipForward,
  onSeek, onSetSpeed, onClose,
}: Props) {
  const [barWidth, setBarWidth] = useState(1);
  const progress = duration > 0 ? Math.min(position / duration, 1) : 0;
  const speedIndex = SPEEDS.indexOf(speed);
  const nextSpeed = SPEEDS[(speedIndex + 1) % SPEEDS.length];
  const { t } = useTranslation();
  const byPhrase = transport.kind === 'phrase';
  const canBack = isLoaded && transport.backward;
  const canForward = isLoaded && transport.forward;
  const canScrub = isLoaded && duration > 0;
  const skipTo = (delta: number) => onSeek(Math.min(duration, Math.max(0, position + delta)));

  return (
    <View style={styles.container}>
      {/* Controls row */}
      <View style={styles.controls}>
        <TouchableOpacity
          onPress={onSkipBack}
          style={styles.skipBtn}
          disabled={!canBack}
          accessibilityRole="button"
          accessibilityState={{ disabled: !canBack }}
          accessibilityLabel={byPhrase ? t.reader.backTwoPhrases : t.reader.backSeconds(TIME_SKIP_SECONDS)}
        >
          <Text style={[styles.skipText, !canBack && styles.disabled]}>{byPhrase ? '◀◀' : `◀${TIME_SKIP_SECONDS}`}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={isPlaying ? onPause : onPlay}
          style={styles.playBtn}
          disabled={!isLoaded}
          accessibilityRole="button"
          accessibilityLabel={isPlaying ? t.reader.pause : t.reader.play}
          accessibilityState={{ disabled: !isLoaded, busy: isLoading }}
        >
          {isLoading
            ? <ActivityIndicator color="#fff" size="small" />
            : <Text style={styles.playBtnText}>{isPlaying ? '⏸' : '▶'}</Text>}
        </TouchableOpacity>

        <TouchableOpacity
          onPress={onSkipForward}
          style={styles.skipBtn}
          disabled={!canForward}
          accessibilityRole="button"
          accessibilityState={{ disabled: !canForward }}
          accessibilityLabel={byPhrase ? t.reader.forwardTwoPhrases : t.reader.forwardSeconds(TIME_SKIP_SECONDS)}
        >
          <Text style={[styles.skipText, !canForward && styles.disabled]}>{byPhrase ? '▶▶' : `${TIME_SKIP_SECONDS}▶`}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => onSetSpeed(nextSpeed)}
          style={styles.speedBtn}
          disabled={!isLoaded}
          accessibilityRole="button"
          accessibilityLabel={t.reader.speed(speed)}
          accessibilityState={{ disabled: !isLoaded }}
        >
          <Text style={[styles.speedText, !isLoaded && styles.disabled]}>
            {speed.toFixed(2).replace('.00', '').replace('.75', '.75')}x
          </Text>
        </TouchableOpacity>

        {onClose && (
          <TouchableOpacity
            onPress={onClose}
            style={styles.closeBtn}
            accessibilityRole="button"
            accessibilityLabel={t.reader.closePlayer}
          >
            <Text style={styles.closeText}>✕</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Progress bar */}
      <TouchableOpacity
        activeOpacity={1}
        onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)}
        onPress={(e) => {
          if (!canScrub) return;
          const x = e.nativeEvent.locationX;
          onSeek((x / barWidth) * duration);
        }}
        hitSlop={{ top: 16, bottom: 16 }}
        style={styles.progressTrack}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={t.reader.progress}
        accessibilityState={{ disabled: !canScrub }}
        accessibilityValue={{ text: `${formatTime(position)} / ${duration > 0 ? formatTime(duration) : '--:--'}` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => {
          if (canScrub) skipTo(e.nativeEvent.actionName === 'increment' ? TIME_SKIP_SECONDS : -TIME_SKIP_SECONDS);
        }}
      >
        <View style={[styles.progressFill, { width: `${progress * 100}%` }]} />
        <View style={[styles.progressThumb, { left: `${progress * 100}%` as any }]} />
      </TouchableOpacity>

      {/* Time row */}
      <View style={styles.timeRow}>
        <Text style={styles.timeText}>{formatTime(position)}</Text>
        {!message && isLoading && <Text style={styles.timeText}>{t.reader.audioLoading}</Text>}
        <Text style={styles.timeText}>{duration > 0 ? formatTime(duration) : '--:--'}</Text>
      </View>
      {message && <Text style={styles.message} accessibilityRole="alert">{message}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  container:      { backgroundColor: '#0D1B2A', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8 },
  controls:       { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginBottom: 10, gap: 12 },
  skipBtn:        { padding: 6 },
  skipText:       { color: '#CBD5E1', fontSize: 13, fontWeight: '600' },
  playBtn:        { width: 48, height: 48, borderRadius: 24, backgroundColor: '#4F46E5', alignItems: 'center', justifyContent: 'center' },
  playBtnText:    { color: '#fff', fontSize: 20 },
  speedBtn:       { backgroundColor: '#1E3A5F', borderRadius: 6, paddingHorizontal: 10, paddingVertical: 6 },
  speedText:      { color: '#93C5FD', fontSize: 13, fontWeight: '700' },
  closeBtn:       { padding: 6 },
  closeText:      { color: '#64748B', fontSize: 16 },
  disabled:       { opacity: 0.3 },
  progressTrack:  { height: 4, backgroundColor: '#1E3A5F', borderRadius: 2, marginHorizontal: 4, marginBottom: 6, justifyContent: 'center' },
  progressFill:   { height: 4, backgroundColor: '#4F46E5', borderRadius: 2, position: 'absolute', left: 0 },
  progressThumb:  { width: 12, height: 12, borderRadius: 6, backgroundColor: '#fff', position: 'absolute', marginLeft: -6, top: -4 },
  timeRow:        { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  timeText:       { color: '#64748B', fontSize: 11 },
  message:        { color: '#FBBF24', fontSize: 12, textAlign: 'center', marginTop: 6 },
});
