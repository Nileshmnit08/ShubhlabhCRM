// "+ Add New Brand": writes to the shared brand master.

import React, { useState } from 'react';
import { Modal, View, Text, TextInput, Alert, StyleSheet } from 'react-native';
import theme from '../constants/theme';
import { BigButton } from './compositionUi';
import { findMaterial } from '../services/CompositionSync';

export default function NewBrandModal({ initialName, rows, bottom, onCreate, onSelect, onClose }) {
  const [name, setName] = useState(initialName || '');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // A match (ignoring capitals and spaces) is offered, never duplicated.
  const offerExisting = (brand) => Alert.alert('पहले से मौजूद है (Already exists)', brand.name, [
    { text: 'वापस', style: 'cancel' },
    { text: 'इसे चुनें (Use this)', onPress: () => onSelect(brand) },
  ]);

  const submit = async () => {
    if (saving) return;
    if (!name.trim()) { setError('ब्रांड का नाम भरें (Brand name is required).'); return; }
    const match = findMaterial(rows, { name });
    if (match) { offerExisting(match); return; }
    setSaving(true);
    try {
      const { outcome, material } = await onCreate({ name, description });
      if (outcome === 'exists') offerExisting(material);
      else if (outcome === 'inactive') setError(`"${material.name}" बंद (inactive) है — CRM admin से चालू करवाएं।`);
      else {
        if (outcome === 'pending') Alert.alert('इंटरनेट नहीं (Offline)', 'ब्रांड फ़ोन पर सहेजा गया — Pending Sync.');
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
      <View style={styles.overlay}>
        <View style={[styles.sheet, { paddingBottom: theme.spacing.lg + bottom }]}>
          <Text style={styles.title}>नया ब्रांड (New Brand)</Text>
          <Text style={styles.label}>ब्रांड का नाम (Brand Name) *</Text>
          <TextInput style={styles.input} value={name} onChangeText={(v) => { setName(v); setError(''); }} maxLength={120} autoFocus />
          <Text style={styles.label}>विवरण (Description, optional)</Text>
          <TextInput style={styles.input} value={description} onChangeText={setDescription} maxLength={500} />
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <BigButton tone="green" label={saving ? 'सहेजा जा रहा है…' : 'ब्रांड सहेजें (Save Brand)'} onPress={submit} disabled={saving} />
          <BigButton tone="plain" label="रद्द करें (Cancel)" onPress={onClose} disabled={saving} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: theme.colors.surface, borderTopLeftRadius: theme.borderRadius.xl, borderTopRightRadius: theme.borderRadius.xl, padding: theme.spacing.lg, gap: theme.spacing.sm },
  title: { fontSize: 17, fontWeight: '800', color: theme.colors.textPrimary },
  label: { fontSize: 12, fontWeight: '700', color: theme.colors.textSecondary },
  input: { borderWidth: 1, borderColor: theme.colors.surfaceBorder, borderRadius: theme.borderRadius.md, paddingHorizontal: 12, paddingVertical: 12, fontSize: 16, fontWeight: '600', color: theme.colors.textPrimary },
  error: { color: theme.colors.danger, fontSize: 13, fontWeight: '700' },
});
