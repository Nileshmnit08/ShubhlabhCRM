// Left-side menu, opened from the Home header. The bottom tabs are unchanged.

import React from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Home, Users, BarChart3, Wallet, Settings, PackageOpen } from 'lucide-react-native';
import theme from '../constants/theme';

const ITEMS = [
  { label: 'होम', icon: Home, tab: 'HomeTab' },
  { label: 'कंपोज़िशन माल खोलना', sub: 'Composition Material Opening', icon: PackageOpen, screen: 'CompositionList' },
  { label: 'मजदूर', icon: Users, tab: 'LabourTab' },
  { label: 'रिपोर्ट', icon: BarChart3, tab: 'ReportsTab' },
  { label: 'लेखाजोखा', icon: Wallet, tab: 'LedgerTab' },
  { label: 'सेटिंग', icon: Settings, tab: 'SettingsTab' },
];

export default function SideMenu({ visible, onClose, navigation }) {
  const insets = useSafeAreaInsets();
  const open = (item) => {
    onClose();
    if (item.screen) navigation.navigate(item.screen);
    else navigation.navigate(item.tab);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.row}>
        <View style={[styles.drawer, { paddingTop: insets.top + 16, paddingBottom: insets.bottom }]}>
          <Text style={styles.brand}>🌾 शुभ लाभ लेबर हिसाब</Text>
          {ITEMS.map((item) => (
            <TouchableOpacity key={item.label} style={styles.item} onPress={() => open(item)} accessibilityRole="menuitem">
              <item.icon size={22} color={theme.colors.primary} />
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>{item.label}</Text>
                {item.sub ? <Text style={styles.sub}>{item.sub}</Text> : null}
              </View>
            </TouchableOpacity>
          ))}
        </View>
        <TouchableOpacity style={styles.backdrop} onPress={onClose} accessibilityLabel="मेनू बंद करें" />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  row: { flex: 1, flexDirection: 'row' },
  drawer: { width: '78%', maxWidth: 320, backgroundColor: theme.colors.surface },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' },
  brand: { fontSize: 17, fontWeight: '900', color: theme.colors.textPrimary, paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.lg },
  item: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: theme.spacing.lg, paddingVertical: 15, borderTopWidth: 1, borderTopColor: theme.colors.surfaceBorder },
  label: { fontSize: 15, fontWeight: '700', color: theme.colors.textPrimary },
  sub: { fontSize: 11, color: theme.colors.textSecondary },
});
