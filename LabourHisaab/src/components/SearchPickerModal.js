// Full-screen searchable list (party and raw-material selection).

import React, { useState } from 'react';
import { Modal, View, Text, TextInput, FlatList, TouchableOpacity, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';
import theme from '../constants/theme';
import { searchMasters } from '../utils/composition';

export default function SearchPickerModal({ visible, title, rows, onPick, onClose, emptyText, addLabel, onAdd }) {
  const [query, setQuery] = useState('');
  const insets = useSafeAreaInsets();
  const close = () => { setQuery(''); onClose(); };
  const matches = searchMasters(rows, query);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={close}>
      <View style={[styles.page, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={styles.header}>
          <Text style={styles.title}>{title}</Text>
          <TouchableOpacity onPress={close} style={styles.close} accessibilityLabel="Close">
            <X size={24} color={theme.colors.textPrimary} />
          </TouchableOpacity>
        </View>
        <TextInput
          style={styles.search}
          value={query}
          onChangeText={setQuery}
          placeholder="खोजें (Search)"
          placeholderTextColor={theme.colors.textMuted}
          autoCorrect={false}
        />
        <FlatList
          data={matches}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => (
            <TouchableOpacity style={styles.row} onPress={() => { setQuery(''); onPick(item); }}>
              <Text style={styles.name}>{item.name}</Text>
              <Text style={styles.sub}>{[item.name_hi, item.code, item.city, item.note].filter(Boolean).join(' · ')}</Text>
            </TouchableOpacity>
          )}
          ListEmptyComponent={<Text style={styles.empty}>{rows.length ? 'कुछ नहीं मिला (No match).' : emptyText}</Text>}
          style={{ flex: 1 }}
        />
        {onAdd ? (
          <TouchableOpacity style={styles.add} onPress={() => { const typed = query.trim(); setQuery(''); onAdd(typed); }}>
            <Text style={styles.addText}>{addLabel}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: theme.colors.background },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: theme.spacing.lg, paddingVertical: theme.spacing.md },
  title: { flex: 1, fontSize: 17, fontWeight: '800', color: theme.colors.textPrimary },
  close: { padding: 6 },
  search: {
    marginHorizontal: theme.spacing.lg, marginBottom: theme.spacing.sm, borderWidth: 1, borderColor: theme.colors.surfaceBorder,
    borderRadius: theme.borderRadius.md, backgroundColor: theme.colors.surface, paddingHorizontal: 14, paddingVertical: 12,
    fontSize: 16, color: theme.colors.textPrimary,
  },
  row: { paddingHorizontal: theme.spacing.lg, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: theme.colors.surfaceBorder, backgroundColor: theme.colors.surface },
  name: { fontSize: 16, fontWeight: '700', color: theme.colors.textPrimary },
  sub: { fontSize: 12, color: theme.colors.textSecondary, marginTop: 2 },
  empty: { padding: theme.spacing.xl, textAlign: 'center', color: theme.colors.textSecondary },
  add: { margin: theme.spacing.lg, borderWidth: 2, borderColor: theme.colors.primary, borderRadius: theme.borderRadius.md, paddingVertical: 14, alignItems: 'center', backgroundColor: theme.colors.surface },
  addText: { fontSize: 15, fontWeight: '800', color: theme.colors.primaryDark },
});
