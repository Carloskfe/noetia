import React from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from '../i18n';
import { formatTime } from '../lib/format-time';
import type { StartChoice } from '../lib/reader-mode';

interface Props {
  visible: boolean;
  choices: StartChoice[];
  heardSeconds: number | null;
  /** The phrase where the user is reading, so the choice names an actual place. */
  readingExcerpt: string | null;
  /** The reading place is from an earlier visit, or from another map: nobody can confirm it is this phrase. */
  needsReview: boolean;
  onChoose: (choice: StartChoice) => void;
  onCancel: () => void;
}

/** Asks where to listen from. Opening or cancelling it changes nothing (D-3). */
export function StartListeningSheet({ visible, choices, heardSeconds, readingExcerpt, needsReview, onChoose, onCancel }: Props) {
  const { t } = useTranslation();
  const s = t.reader.start;
  const labels: Record<StartChoice, string> = {
    heard: s.heard(formatTime(heardSeconds ?? 0)),
    reading: s.reading,
    pick: s.pick,
    beginning: s.beginning,
  };
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onCancel}>
      <TouchableOpacity style={styles.overlay} onPress={onCancel} activeOpacity={1} accessible={false}>
        <View style={styles.sheet} onStartShouldSetResponder={() => true}>
          <View style={styles.handle} />
          <Text style={styles.title} accessibilityRole="header">{s.title}</Text>
          {needsReview && choices.includes('reading') && <Text style={styles.review}>{t.reader.placeNeedsReview}</Text>}
          {choices.map((choice, i) => (
            <TouchableOpacity
              key={choice}
              style={[styles.choice, i === 0 && styles.first]}
              onPress={() => onChoose(choice)}
              accessibilityRole="button"
            >
              <Text style={[styles.choiceText, i === 0 && styles.firstText]}>{labels[choice]}</Text>
              {choice === 'reading' && readingExcerpt && (
                <Text style={[styles.excerpt, i === 0 && styles.firstText]} numberOfLines={2}>{readingExcerpt}</Text>
              )}
            </TouchableOpacity>
          ))}
          <TouchableOpacity style={styles.cancel} onPress={onCancel} accessibilityRole="button">
            <Text style={styles.cancelText}>{t.reader.cancel}</Text>
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay:    { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet:      { backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 24, paddingBottom: 40 },
  handle:     { width: 40, height: 4, backgroundColor: '#E5E7EB', borderRadius: 2, alignSelf: 'center', marginBottom: 20 },
  title:      { fontSize: 18, fontWeight: '700', color: '#0D1B2A', marginBottom: 16 },
  review:     { fontSize: 13, color: '#92400E', backgroundColor: '#FEF3C7', borderRadius: 8, padding: 10, marginBottom: 12 },
  choice:     { backgroundColor: '#EEF2FF', borderRadius: 10, paddingVertical: 14, paddingHorizontal: 16, alignItems: 'center', marginBottom: 10 },
  choiceText: { color: '#4F46E5', fontSize: 16, fontWeight: '600' },
  first:      { backgroundColor: '#4F46E5' },
  firstText:  { color: '#fff' },
  excerpt:    { color: '#374151', fontSize: 13, fontStyle: 'italic', marginTop: 4, textAlign: 'center' },
  cancel:     { paddingVertical: 12, alignItems: 'center' },
  cancelText: { color: '#6B7280', fontSize: 15 },
});
