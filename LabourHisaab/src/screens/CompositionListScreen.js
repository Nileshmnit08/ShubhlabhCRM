// Composition Material Opening — the supervisor's records.

import React, { useEffect } from 'react';
import { View, Text, FlatList, TouchableOpacity, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import theme from '../constants/theme';
import { useComposition } from '../context/CompositionContext';
import { isCloudConfigured } from '../services/supabase';
import { openingTotals, formatKg } from '../utils/composition';
import { formatHindiDate } from '../utils/dates';
import { BigButton, ScreenHeader, StatusChip } from '../components/compositionUi';

export default function CompositionListScreen({ navigation }) {
  const { user, records, status, sync } = useComposition();
  const insets = useSafeAreaInsets();

  useEffect(() => { sync(); }, []);

  return (
    <View style={styles.page}>
      <ScreenHeader title="कंपोज़िशन माल खोलना" subtitle="Composition Material Opening" onBack={() => navigation.goBack()} />

      {!user ? (
        <View style={styles.center}>
          <Text style={styles.note}>
            {isCloudConfigured
              ? 'पहले सेटिंग में साइन इन करें।\nSign in from Settings to record composition openings.'
              : 'इस ऐप बिल्ड में क्लाउड सेटअप नहीं है।\nCloud is not set up in this build.'}
          </Text>
          <BigButton label="सेटिंग खोलें (Open Settings)" onPress={() => navigation.navigate('MainTabs', { screen: 'SettingsTab' })} />
        </View>
      ) : (
        <>
          <View style={styles.syncRow}>
            <Text style={[styles.syncText, status.error && { color: theme.colors.danger }]}>
              {status.running ? 'सिंक हो रहा है… (Syncing)' : status.offline ? 'ऑफ़लाइन — बाद में अपने-आप भेजा जाएगा (Offline)' : status.error || 'सिंक ठीक है (Up to date)'}
            </Text>
            <TouchableOpacity onPress={sync} disabled={status.running} style={styles.syncButton}>
              <Text style={styles.syncButtonText}>सिंक (Sync)</Text>
            </TouchableOpacity>
          </View>

          <FlatList
            data={records}
            keyExtractor={(r) => r.id}
            contentContainerStyle={{ padding: theme.spacing.lg, paddingBottom: 100 + insets.bottom }}
            renderItem={({ item }) => {
              const totals = openingTotals(item.ingredients);
              return (
                <TouchableOpacity style={styles.card} onPress={() => navigation.navigate('CompositionEditor', { id: item.id })}>
                  <Text style={styles.customer}>{item.customerName}</Text>
                  <Text style={styles.meta}>{formatHindiDate(item.productionDate)} · बैच {item.batchRef}</Text>
                  <Text style={styles.meta}>{totals.count} माल · {totals.bags} बोरी · {formatKg(totals.kg)} kg</Text>
                  <View style={{ marginTop: 6 }}><StatusChip record={item} /></View>
                </TouchableOpacity>
              );
            }}
            ListEmptyComponent={<Text style={styles.note}>अभी कोई रिकॉर्ड नहीं है।{'\n'}No composition openings yet.</Text>}
          />

          <View style={[styles.footer, { paddingBottom: theme.spacing.md + insets.bottom }]}>
            <BigButton label="+ नया रिकॉर्ड (New Opening)" onPress={() => navigation.navigate('CompositionEditor', {})} />
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: theme.colors.background },
  center: { padding: theme.spacing.xl, gap: theme.spacing.lg },
  note: { textAlign: 'center', color: theme.colors.textSecondary, fontSize: 14, lineHeight: 22, marginTop: theme.spacing.lg },
  syncRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: theme.spacing.lg, paddingTop: theme.spacing.md, gap: 8 },
  syncText: { flex: 1, fontSize: 12, color: theme.colors.textSecondary },
  syncButton: { borderWidth: 1, borderColor: theme.colors.primary, borderRadius: theme.borderRadius.sm, paddingHorizontal: 12, paddingVertical: 8 },
  syncButtonText: { color: theme.colors.primaryDark, fontWeight: '800', fontSize: 12 },
  card: { backgroundColor: theme.colors.surface, borderRadius: theme.borderRadius.lg, borderWidth: 1, borderColor: theme.colors.surfaceBorder, padding: theme.spacing.lg, marginBottom: theme.spacing.md },
  customer: { fontSize: 16, fontWeight: '800', color: theme.colors.textPrimary },
  meta: { fontSize: 13, color: theme.colors.textSecondary, marginTop: 3 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: theme.spacing.md, backgroundColor: theme.colors.surface, borderTopWidth: 1, borderTopColor: theme.colors.surfaceBorder },
});
