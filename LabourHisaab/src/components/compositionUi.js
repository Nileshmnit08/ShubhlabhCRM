// Shared bits of the Composition Material Opening screens.

import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft } from 'lucide-react-native';
import theme from '../constants/theme';
import { syncState } from '../services/CompositionSync';

const STATES = {
  locked: ['पहले ही जमा हो चुका (Already submitted)', theme.colors.dangerDark, theme.colors.dangerLight],
  'draft-local': ['ड्राफ्ट · फ़ोन पर (Draft, not synced)', theme.colors.warning, theme.colors.warningLight],
  draft: ['ड्राफ्ट · सिंक हो गया (Draft synced)', theme.colors.textSecondary, theme.colors.surfaceVariant],
  'submit-pending': ['जमा बाकी (Submit pending sync)', theme.colors.warning, theme.colors.warningLight],
  'correction-pending': ['सुधार बाकी (Correction pending sync)', theme.colors.warning, theme.colors.warningLight],
  submitted: ['जमा हो गया (Submitted)', theme.colors.successDark, theme.colors.successLight],
  failed: ['सिंक विफल (Sync failed)', theme.colors.dangerDark, theme.colors.dangerLight],
  conflict: ['टकराव (Changed elsewhere)', theme.colors.dangerDark, theme.colors.dangerLight],
};

export function StatusChip({ record }) {
  const [label, color, backgroundColor] = STATES[syncState(record)];
  return (
    <View style={[styles.chip, { backgroundColor }]}>
      <Text style={[styles.chipText, { color }]}>{label}</Text>
    </View>
  );
}

export function ScreenHeader({ title, subtitle, onBack, right }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
      <TouchableOpacity onPress={onBack} style={styles.back} accessibilityLabel="Back">
        <ChevronLeft size={26} color="#FFF" />
      </TouchableOpacity>
      <View style={{ flex: 1 }}>
        <Text style={styles.headerTitle}>{title}</Text>
        {subtitle ? <Text style={styles.headerSubtitle}>{subtitle}</Text> : null}
      </View>
      {right}
    </View>
  );
}

export function BigButton({ label, onPress, tone = 'primary', disabled = false, style }) {
  const backgroundColor = tone === 'primary' ? theme.colors.primary : tone === 'green' ? theme.colors.kpiGreen
    : tone === 'danger' ? theme.colors.dangerLight : theme.colors.surfaceVariant;
  const color = tone === 'primary' || tone === 'green' ? '#FFF' : tone === 'danger' ? theme.colors.dangerDark : theme.colors.textPrimary;
  return (
    <TouchableOpacity style={[styles.button, { backgroundColor }, disabled && { opacity: 0.5 }, style]} onPress={onPress} disabled={disabled} accessibilityRole="button">
      <Text style={[styles.buttonText, { color }]}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  chip: { alignSelf: 'flex-start', borderRadius: theme.borderRadius.round, paddingHorizontal: 10, paddingVertical: 3 },
  chipText: { fontSize: 11, fontWeight: '800' },
  header: { flexDirection: 'row', alignItems: 'center', backgroundColor: theme.colors.primary, paddingHorizontal: 10, paddingBottom: 12, gap: 6 },
  back: { padding: 6 },
  headerTitle: { color: '#FFF', fontSize: 17, fontWeight: '900' },
  headerSubtitle: { color: '#FFF', fontSize: 12, opacity: 0.9 },
  button: { borderRadius: theme.borderRadius.md, paddingVertical: 15, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 15, fontWeight: '800' },
});
