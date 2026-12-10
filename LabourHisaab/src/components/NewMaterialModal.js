// "+ Add New Raw Material": a short form that writes to the CRM Raw Material Master.

import React, { useState } from 'react';
import { Modal, View, Text, TextInput, ScrollView, TouchableOpacity, Alert, StyleSheet, KeyboardAvoidingView, Platform } from 'react-native';
import theme from '../constants/theme';
import { BigButton } from './compositionUi';
import { findMaterial } from '../services/CompositionSync';
import { parseQuantity, MAX_BAG_WEIGHT_KG } from '../utils/composition';

export default function NewMaterialModal({ initialName, rows, categories, bottom, onCreate, onSelect, onClose }) {
  const [form, setForm] = useState({ name: initialName || '', code: '', category: null, bagWeight: '', remarks: '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (patch) => { setError(''); setForm((f) => ({ ...f, ...patch })); };

  // A match is shown, never duplicated; the supervisor decides whether to use it.
  const offerExisting = (material) => Alert.alert(
    'पहले से मौजूद है (Already exists)',
    [material.name, material.name_hi, material.code].filter(Boolean).join(' · '),
    [
      { text: 'वापस', style: 'cancel' },
      { text: 'इसे चुनें (Use this)', onPress: () => onSelect(material) },
    ],
  );

  const submit = async () => {
    if (saving) return;
    if (!form.name.trim()) { setError('माल का नाम भरें (Name is required).'); return; }
    const weight = form.bagWeight.trim() ? parseQuantity(form.bagWeight) : null;
    if (weight !== null && !(weight > 0 && weight <= MAX_BAG_WEIGHT_KG)) { setError('बोरी का वजन 0 से अधिक रखें (Bag weight must be above 0).'); return; }
    const match = findMaterial(rows, form);
    if (match) { offerExisting(match); return; }

    setSaving(true);
    try {
      const { outcome, material } = await onCreate({ ...form, bagWeightKg: weight });
      if (outcome === 'exists') offerExisting(material);
      else if (outcome === 'inactive') setError(`"${material.name}" पहले से है पर बंद (inactive) है — CRM admin से चालू करवाएं।`);
      else if (outcome === 'code_taken') setError(`कोड ${material.code} पहले से "${material.name}" का है (Code already used).`);
      else {
        if (outcome === 'pending') {
          Alert.alert('इंटरनेट नहीं (Offline)', 'माल फ़ोन पर सहेजा गया — Pending Sync. इंटरनेट आने पर CRM में जुड़ेगा।');
        }
        onSelect(material);
      }
    } catch (e) {
      setError(e?.message || String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView style={styles.scroll} contentContainerStyle={[styles.sheet, { paddingBottom: theme.spacing.lg + bottom }]} keyboardShouldPersistTaps="handled">
          <Text style={styles.title}>नया कच्चा माल (New Raw Material)</Text>

          <Text style={styles.label}>माल का नाम (Name) *</Text>
          <TextInput style={styles.input} value={form.name} onChangeText={(name) => set({ name })} maxLength={255} autoFocus />

          <Text style={styles.label}>कोड (Code, optional — खाली छोड़ें तो अपने-आप बनेगा)</Text>
          <TextInput style={styles.input} value={form.code} onChangeText={(code) => set({ code })} maxLength={50} autoCapitalize="characters" autoCorrect={false} />

          {categories.length ? (
            <>
              <Text style={styles.label}>श्रेणी (Category, optional)</Text>
              <View style={styles.chips}>
                {categories.map((category) => (
                  <TouchableOpacity key={category} style={[styles.chip, form.category === category && styles.chipOn]}
                    onPress={() => set({ category: form.category === category ? null : category })}>
                    <Text style={[styles.chipText, form.category === category && styles.chipTextOn]}>{category}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </>
          ) : null}

          <View style={styles.pair}>
            <View style={{ flex: 2 }}>
              <Text style={styles.label}>बोरी का वजन (kg, optional)</Text>
              <TextInput style={styles.input} value={form.bagWeight} onChangeText={(bagWeight) => set({ bagWeight })} keyboardType="decimal-pad" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>इकाई (Unit)</Text>
              <Text style={[styles.input, styles.fixed]}>kg</Text>
            </View>
          </View>

          <Text style={styles.label}>टिप्पणी (Remarks, optional)</Text>
          <TextInput style={styles.input} value={form.remarks} onChangeText={(remarks) => set({ remarks })} maxLength={1000} />

          {error ? <Text style={styles.error}>{error}</Text> : null}
          <BigButton tone="green" label={saving ? 'सहेजा जा रहा है…' : 'माल सहेजें (Save Raw Material)'} onPress={submit} disabled={saving} />
          <BigButton tone="plain" label="रद्द करें (Cancel)" onPress={onClose} disabled={saving} />
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  scroll: { flexGrow: 0, maxHeight: '92%' },
  sheet: { backgroundColor: theme.colors.surface, borderTopLeftRadius: theme.borderRadius.xl, borderTopRightRadius: theme.borderRadius.xl, padding: theme.spacing.lg, gap: theme.spacing.sm },
  title: { fontSize: 17, fontWeight: '800', color: theme.colors.textPrimary },
  label: { fontSize: 12, fontWeight: '700', color: theme.colors.textSecondary },
  input: { borderWidth: 1, borderColor: theme.colors.surfaceBorder, borderRadius: theme.borderRadius.md, paddingHorizontal: 12, paddingVertical: 12, fontSize: 16, fontWeight: '600', color: theme.colors.textPrimary },
  fixed: { backgroundColor: theme.colors.surfaceVariant },
  pair: { flexDirection: 'row', gap: theme.spacing.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderColor: theme.colors.surfaceBorder, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  chipOn: { backgroundColor: theme.colors.primary, borderColor: theme.colors.primary },
  chipText: { fontSize: 13, fontWeight: '700', color: theme.colors.textPrimary },
  chipTextOn: { color: '#FFF' },
  error: { color: theme.colors.danger, fontSize: 13, fontWeight: '700' },
});
