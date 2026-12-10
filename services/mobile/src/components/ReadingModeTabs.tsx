import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from '../i18n';
import { BookCapabilities, isModeAvailable, READING_MODES } from '../lib/reader-mode';
import type { ReadingMode } from '../lib/reader-navigation';

interface Props {
  mode: ReadingMode;
  book: BookCapabilities;
  onSelect: (mode: ReadingMode) => void;
}

export function ReadingModeTabs({ mode, book, onSelect }: Props) {
  const { t } = useTranslation();
  const labels: Record<ReadingMode, string> = {
    'text-only': t.reader.modes.textOnly,
    hybrid: t.reader.modes.hybrid,
    'audio-only': t.reader.modes.audioOnly,
  };
  return (
    <View style={styles.row} accessibilityRole="tablist" accessibilityLabel={t.reader.modes.label}>
      {READING_MODES.map((m) => {
        const selected = m === mode;
        const disabled = !isModeAvailable(m, book);
        return (
          <TouchableOpacity
            key={m}
            style={[styles.tab, selected && styles.tabSelected]}
            onPress={() => onSelect(m)}
            disabled={disabled}
            accessibilityRole="tab"
            accessibilityState={{ selected, disabled }}
            accessibilityHint={disabled ? t.reader.modes.unavailable : undefined}
          >
            <Text style={[styles.text, selected && styles.textSelected, disabled && styles.textDisabled]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
              {labels[m]}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row:          { flexDirection: 'row', backgroundColor: '#F3F4F6', borderRadius: 10, padding: 3, marginHorizontal: 16, marginVertical: 8 },
  tab:          { flexGrow: 1, flexShrink: 1, minHeight: 44, borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  tabSelected:  { backgroundColor: '#4F46E5' },
  text:         { fontSize: 14, fontWeight: '600', color: '#374151' },
  textSelected: { color: '#fff' },
  textDisabled: { color: '#9CA3AF', fontWeight: '400' },
});
