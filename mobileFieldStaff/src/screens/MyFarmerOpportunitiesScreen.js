import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialIcons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { categorizeFarmerOpportunities } from '../utils/farmerOpportunities';
import { homeColors as c, elevation, rounded } from '../theme/tokens';

const BUCKETS = [
  { key: 'toVisitToday', label: 'Visit Today' },
  { key: 'requiringFollowUp', label: 'Follow-up Due' },
  { key: 'hotInterest', label: 'Hot Interest' },
  { key: 'trialDiscussions', label: 'Trial Discussions' },
  { key: 'pendingOrders', label: 'Pending Orders' },
  { key: 'repeatOrderFollowUp', label: 'Repeat Follow-up' },
];

export function MyFarmerOpportunitiesScreen({ navigation }) {
  const { staffProfile } = useAuth();
  const [selectedBucket, setSelectedBucket] = useState('toVisitToday');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [buckets, setBuckets] = useState({
    toVisitToday: [],
    requiringFollowUp: [],
    hotInterest: [],
    trialDiscussions: [],
    pendingOrders: [],
    repeatOrderFollowUp: [],
  });

  const loadData = useCallback(async () => {
    try {
      const staffId = staffProfile?.id;
      const [profRes, oppRes, fuRes, reqRes] = await Promise.all([
        supabase
          .from('crm_farmer_profiles')
          .select('id, party_id, farm_name, village, interest_level, next_follow_up_date, submitted_by, crm_parties!inner(id, display_name, legal_or_core_name, mobile, assigned_owner_id)')
          .limit(200),
        supabase.from('crm_farmer_opportunities').select('id, party_id, product_name, status').limit(200),
        supabase.from('follow_ups').select('id, party_id, due_at, status').neq('status', 'Cancelled').limit(200),
        supabase.from('requirements').select('id, party_id, status, order_status').limit(200),
      ]);

      const allFarmers = (profRes.data || []).filter(
        (f) => !staffId || f.submitted_by === staffId || f.crm_parties?.assigned_owner_id === staffId
      );

      setBuckets(
        categorizeFarmerOpportunities({
          farmers: allFarmers,
          opportunities: oppRes.data || [],
          followUps: fuRes.data || [],
          requirements: reqRes.data || [],
        })
      );
    } catch (_e) {
      // Offline or unprovisioned schema handled gracefully
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [staffProfile?.id]);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  const items = buckets[selectedBucket] || [];

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <MaterialIcons name="arrow-back" size={22} color={c.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.title}>My Farmer Opportunities</Text>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabScroll} contentContainerStyle={styles.tabRow}>
        {BUCKETS.map((b) => {
          const active = selectedBucket === b.key;
          const count = (buckets[b.key] || []).length;
          return (
            <TouchableOpacity
              key={b.key}
              style={[styles.tabPill, active && styles.tabPillActive]}
              onPress={() => setSelectedBucket(b.key)}
            >
              <Text style={[styles.tabText, active && styles.tabTextActive]}>
                {b.label} ({count})
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={c.blue} />
        </View>
      ) : (
        <ScrollView
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadData(); }} />}
          contentContainerStyle={styles.listContent}
        >
          {items.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyText}>No farmers in this category right now.</Text>
            </View>
          ) : (
            items.map((f) => {
              const party = f.crm_parties || {};
              const name = party.display_name || party.legal_or_core_name || f.farm_name || 'Farmer';
              return (
                <TouchableOpacity
                  key={f.party_id || f.id}
                  style={[styles.card, elevation.level1]}
                  onPress={() => navigation.navigate('CustomerProfile', { customerId: f.party_id })}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.farmerName}>{name}</Text>
                    <Text style={styles.farmerMeta}>
                      {f.village || 'Village N/A'} • {f.interest_level || 'Unrated'}
                    </Text>
                    {f.next_follow_up_date && (
                      <Text style={styles.farmerDate}>Follow-up: {f.next_follow_up_date}</Text>
                    )}
                  </View>
                  <MaterialIcons name="chevron-right" size={22} color={c.textMuted} />
                </TouchableOpacity>
              );
            })
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  header: { flexDirection: 'row', alignItems: 'center', padding: 14, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e2e8f0' },
  backBtn: { marginRight: 10, padding: 4 },
  title: { fontSize: 18, fontWeight: '700', color: '#0f172a' },
  tabScroll: { maxHeight: 52, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e2e8f0' },
  tabRow: { paddingHorizontal: 12, paddingVertical: 8, gap: 8, alignItems: 'center' },
  tabPill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, backgroundColor: '#f1f5f9' },
  tabPillActive: { backgroundColor: c.blue },
  tabText: { fontSize: 13, fontWeight: '600', color: '#475569' },
  tabTextActive: { color: '#fff' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  listContent: { padding: 12, gap: 10 },
  card: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', padding: 14, borderRadius: rounded.md || 10 },
  farmerName: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  farmerMeta: { fontSize: 13, color: '#64748b', marginTop: 2 },
  farmerDate: { fontSize: 12, color: c.blue, marginTop: 4 },
  emptyBox: { padding: 24, alignItems: 'center' },
  emptyText: { color: '#64748b', fontSize: 14 },
});
