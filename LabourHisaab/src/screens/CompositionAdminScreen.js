// All composition openings, for a CRM admin. Read live from the server and never stored on the
// phone; the server's row level security is what limits this to admins.

import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, FlatList, TouchableOpacity, Alert, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import theme from '../constants/theme';
import { useComposition } from '../context/CompositionContext';
import { ADMIN_PAGE_SIZE } from '../services/CompositionSync';
import { formatKg } from '../utils/composition';
import { formatHindiDate } from '../utils/dates';
import { formatIstDateTime } from '../utils/dailyRegister';
import DatePickerModal from '../components/DatePickerModal';
import { BigButton, ScreenHeader } from '../components/compositionUi';

export default function CompositionAdminScreen({ navigation }) {
  const { isAdmin, adminSearch, adminGet } = useComposition();
  const insets = useSafeAreaInsets();
  const [filters, setFilters] = useState({ customer: '', batch: '', date: null });
  const [rows, setRows] = useState([]);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dateOpen, setDateOpen] = useState(false);

  const load = async (next = filters, offset = 0) => {
    setBusy(true);
    setError('');
    try {
      const page = await adminSearch({ ...next, offset });
      setRows((current) => (offset ? [...current, ...page] : page));
      setMore(page.length === ADMIN_PAGE_SIZE);
    } catch (e) {
      setRows([]);
      setError(`रिकॉर्ड लोड नहीं हुए (Could not load): ${e?.message || e}`);
    } finally {
      setBusy(false);
    }
  };

  // Reload on each visit, so a correction shows at once.
  useEffect(() => navigation.addListener('focus', () => { if (isAdmin) load(); }), [navigation, isAdmin, filters]);

  const open = async (row) => {
    if (busy) return;
    setBusy(true);
    try {
      const adminRecord = await adminGet(row.id);
      navigation.navigate('CompositionEditor', { adminRecord });
    } catch (e) {
      Alert.alert('त्रुटि (Error)', e?.message || String(e));
    } finally {
      setBusy(false);
    }
  };

  if (!isAdmin) {
    return (
      <View style={styles.page}>
        <ScreenHeader title="सभी रिकॉर्ड" onBack={() => navigation.goBack()} />
        <Text style={styles.note}>केवल Admin के लिए (Admin only).</Text>
      </View>
    );
  }

  const pickDate = (date) => {
    const next = { ...filters, date };
    setFilters(next);
    setDateOpen(false);
    load(next);
  };

  return (
    <View style={styles.page}>
      <ScreenHeader title="सभी रिकॉर्ड (All Records)" subtitle="Admin" onBack={() => navigation.goBack()} />

      <View style={styles.filters}>
        <TextInput style={styles.input} placeholder="पार्टी (Customer)" placeholderTextColor={theme.colors.textMuted}
          value={filters.customer} onChangeText={(customer) => setFilters((f) => ({ ...f, customer }))} />
        <TextInput style={styles.input} placeholder="बैच (Batch)" placeholderTextColor={theme.colors.textMuted}
          value={filters.batch} onChangeText={(batch) => setFilters((f) => ({ ...f, batch }))} />
        <View style={styles.pair}>
          <TouchableOpacity style={[styles.input, { flex: 1 }]} onPress={() => setDateOpen(true)}>
            <Text style={styles.value}>{filters.date ? formatHindiDate(filters.date) : 'सभी तारीख (Any date)'}</Text>
          </TouchableOpacity>
          {filters.date ? <TouchableOpacity style={styles.clear} onPress={() => pickDate(null)}><Text style={styles.value}>✕</Text></TouchableOpacity> : null}
        </View>
        <BigButton label={busy ? 'लोड हो रहा है…' : 'खोजें (Search)'} onPress={() => load()} disabled={busy} />
        {error ? <Text style={styles.error}>{error}</Text> : null}
      </View>

      <FlatList
        data={rows}
        keyExtractor={(r) => r.id}
        contentContainerStyle={{ padding: theme.spacing.lg, paddingBottom: 40 + insets.bottom }}
        renderItem={({ item }) => (
          <TouchableOpacity style={styles.card} onPress={() => open(item)}>
            <Text style={styles.customer}>{item.customer_name}</Text>
            <Text style={styles.meta}>{[item.brand_name, item.mesh_type_name, item.molasses_grade].filter(Boolean).join(' · ') || 'ब्रांड दर्ज नहीं (Unclassified)'}</Text>
            <Text style={styles.meta}>{formatHindiDate(item.production_date)} · बैच {item.batch_ref} · {item.status}</Text>
            <Text style={styles.meta}>{item.ingredient_count} माल · {item.total_bags} बोरी · {formatKg(item.total_quantity_kg)} kg</Text>
            <Text style={styles.meta}>{item.supervisor_name}{item.submitted_at ? ` · ${formatIstDateTime(item.submitted_at)}` : ''}</Text>
          </TouchableOpacity>
        )}
        ListEmptyComponent={busy || error ? null : <Text style={styles.note}>कोई रिकॉर्ड नहीं मिला (No records).</Text>}
        ListFooterComponent={more ? <BigButton tone="plain" label="और दिखाएं (More)" onPress={() => load(filters, rows.length)} disabled={busy} /> : null}
      />

      {dateOpen ? <DatePickerModal value={filters.date} onPick={pickDate} onClose={() => setDateOpen(false)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: theme.colors.background },
  filters: { padding: theme.spacing.lg, paddingBottom: 0, gap: theme.spacing.sm },
  input: { borderWidth: 1, borderColor: theme.colors.surfaceBorder, borderRadius: theme.borderRadius.md, backgroundColor: theme.colors.surface, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: theme.colors.textPrimary },
  value: { fontSize: 15, color: theme.colors.textPrimary },
  pair: { flexDirection: 'row', gap: theme.spacing.sm },
  clear: { justifyContent: 'center', paddingHorizontal: 14 },
  card: { backgroundColor: theme.colors.surface, borderRadius: theme.borderRadius.lg, borderWidth: 1, borderColor: theme.colors.surfaceBorder, padding: theme.spacing.lg, marginBottom: theme.spacing.md },
  customer: { fontSize: 16, fontWeight: '800', color: theme.colors.textPrimary },
  meta: { fontSize: 13, color: theme.colors.textSecondary, marginTop: 3 },
  note: { textAlign: 'center', color: theme.colors.textSecondary, fontSize: 14, marginTop: theme.spacing.lg },
  error: { color: theme.colors.danger, fontSize: 12, fontWeight: '600' },
});
