// Month calendar for picking a production date (no future dates).

import React, { useState } from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import theme from '../constants/theme';
import { BigButton } from './compositionUi';
import { todayYmd, formatHindiMonth, monthOf, shiftMonth, monthGrid, HINDI_WEEKDAYS_SHORT } from '../utils/dates';

export default function DatePickerModal({ value, onPick, onClose }) {
  const [month, setMonth] = useState(monthOf(value || todayYmd()));
  const today = todayYmd();

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          <View style={styles.row}>
            <TouchableOpacity style={styles.monthButton} onPress={() => setMonth(shiftMonth(month, -1))}><Text style={styles.arrow}>‹</Text></TouchableOpacity>
            <Text style={styles.title}>{formatHindiMonth(month.year, month.month)}</Text>
            <TouchableOpacity style={styles.monthButton} onPress={() => setMonth(shiftMonth(month, 1))}><Text style={styles.arrow}>›</Text></TouchableOpacity>
          </View>
          <View style={styles.week}>
            {HINDI_WEEKDAYS_SHORT.map((d) => <Text key={d} style={styles.weekday}>{d}</Text>)}
          </View>
          <View style={styles.days}>
            {monthGrid(month.year, month.month).flat().map((ymd, i) => (
              <TouchableOpacity key={ymd || `blank-${i}`} style={styles.day} disabled={!ymd || ymd > today} onPress={() => onPick(ymd)}>
                <Text style={[styles.dayText, ymd === value && styles.selected, ymd > today && { opacity: 0.3 }]}>
                  {ymd ? Number(ymd.slice(8)) : ''}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          <BigButton tone="plain" label="बंद करें (Close)" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: theme.colors.surface, borderTopLeftRadius: theme.borderRadius.xl, borderTopRightRadius: theme.borderRadius.xl, padding: theme.spacing.lg, gap: theme.spacing.sm },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 16, fontWeight: '800', color: theme.colors.textPrimary },
  monthButton: { paddingHorizontal: 16, paddingVertical: 4 },
  arrow: { fontSize: 28, color: theme.colors.primary },
  week: { flexDirection: 'row' },
  weekday: { width: `${100 / 7}%`, textAlign: 'center', fontSize: 11, color: theme.colors.textSecondary },
  days: { flexDirection: 'row', flexWrap: 'wrap' },
  day: { width: `${100 / 7}%`, alignItems: 'center', paddingVertical: 8 },
  dayText: { fontSize: 15, color: theme.colors.textPrimary, minWidth: 30, textAlign: 'center' },
  selected: { backgroundColor: theme.colors.primary, color: '#FFF', borderRadius: 6, overflow: 'hidden' },
});
