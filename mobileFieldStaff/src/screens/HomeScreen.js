import React, { useState, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, RefreshControl, ActivityIndicator, Image, Platform, ToastAndroid, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { MaterialIcons, MaterialCommunityIcons as Icon } from '@expo/vector-icons';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { typography, elevation, rounded, homeColors as c } from '../theme/tokens';
import { FieldSessionCard, AttendanceCard } from '../components';
import { greetingFor, firstNameOf } from '../utils/greeting';
import { useAuth } from '../context/AuthContext';
import { useSync } from '../context/SyncContext';
import { useNotifications } from '../context/NotificationContext';
import { supabase } from '../lib/supabase';

// FA-HOME-CORPORATE-UI-03: presentation only. Data, calculations and destinations are unchanged.

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const todayLabel = (d) => {
  return `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;
};
// 'YYYY-MM-DD' → '8 Dec', without a time-zone shift.
const dayLabel = (ymd) => {
  const [, month, day] = String(ymd || '').split('-').map(Number);
  return month && day ? `${day} ${MONTHS[month - 1]}` : '';
};
const initials = (name) => String(name || '').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

/** What the sync queue says right now; no "last synced" time is recorded by the app. */
const syncStatus = ({ isOnline, isSyncing, pendingCount, failedCount }) => {
  const waiting = typeof pendingCount === 'number' ? pendingCount : 0;
  if (!isOnline) return waiting ? `Offline · ${waiting} waiting to upload` : 'Offline';
  if (failedCount > 0) return `Online · ${failedCount} failed to upload`;
  if (isSyncing) return 'Online · syncing…';
  return waiting ? `Online · ${waiting} waiting to upload` : 'Online';
};

// Statuses the CRM's requirement view already treats as no longer open.
const CLOSED_REQUEST = ['Closed', 'Fulfilled', 'Completed', 'Cancelled', 'Lost', 'Won'];

const Metric = ({ label, value, color, onPress, first }) => (
  <TouchableOpacity style={[styles.metric, !first && styles.metricDivider]} onPress={onPress} activeOpacity={0.7}
    accessibilityRole="button" accessibilityLabel={`${label}: ${value}`}>
    <View style={[styles.metricAccent, { backgroundColor: color }]} />
    <Text style={styles.metricLabel} numberOfLines={2} maxFontSizeMultiplier={1.35}>{label}</Text>
    <Text style={[styles.metricValue, { color }]} numberOfLines={1} maxFontSizeMultiplier={1.35}>{value}</Text>
  </TouchableOpacity>
);
const Row = ({ title, subtitle, right, onPress }) => (
  <TouchableOpacity style={styles.row} onPress={onPress} accessibilityRole="button">
    <View style={styles.flex}>
      <Text style={styles.rowTitle}>{title}</Text>
      <Text style={styles.rowSub}>{subtitle}</Text>
    </View>
    {right || <MaterialIcons name="chevron-right" size={20} color={c.textMuted} />}
  </TouchableOpacity>
);

const Section = ({ title, actionTitle, onAction, children }) => (
  <View style={[styles.card, styles.section, elevation.level1]}>
    <View style={styles.sectionHeader}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {onAction && (
        <TouchableOpacity onPress={onAction} style={styles.sectionActionBox} accessibilityRole="button">
          <Text style={styles.sectionAction}>{actionTitle}</Text>
        </TouchableOpacity>
      )}
    </View>
    {children}
  </View>
);

export function HomeScreen({ navigation }) {
  const { staffProfile, session } = useAuth();
  const sync = useSync();
  const { isOnline } = sync;
  const { unreadCount } = useNotifications();
  const isFocused = useIsFocused();

  const [refreshing, setRefreshing] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [queueLoaded, setQueueLoaded] = useState(false);
  const [requirementsLoaded, setRequirementsLoaded] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const { width, fontScale } = useWindowDimensions();
  const narrow = width / (fontScale || 1) < 330;

  // Keeps the greeting and date current while the screen stays open.
  useFocusEffect(
    useCallback(() => {
      setNow(new Date());
      const timer = setInterval(() => setNow(new Date()), 60000);
      return () => clearInterval(timer);
    }, [])
  );

  const [workQueue, setWorkQueue] = useState([]);
  const [requirements, setRequirements] = useState([]);
  const [schemes, setSchemes] = useState([]);

  // Refresh on focus
  useFocusEffect(
    useCallback(() => {
      if (session?.user?.id) {
        fetchHomeData();
      }
    }, [session?.user?.id])
  );

  const fetchHomeData = async (isPull = false) => {
    if (!session?.user?.id) return;
    if (isPull) setRefreshing(true);
    else if (!workQueue.length) setIsLoading(true);

    try {
      const userId = session.user.id;

      // 1. Fetch Work Queue
      const { data: queueData } = await supabase
        .from('v_salesperson_work_queue')
        .select('*')
        .eq('assigned_owner_id', userId)
        .order('priority_score', { ascending: true })
        .order('relevant_date', { ascending: true });

      if (queueData) {
        setWorkQueue(queueData);
        setQueueLoaded(true);
      }

      // 2. Fetch Recent Requirements
      // Try to join with crm_parties to get customer name
      const { data: reqData } = await supabase
        .from('requirements')
        .select('*, crm_parties(display_name)')
        .eq('assigned_to', userId)
        .order('created_at', { ascending: false })
        .limit(3);

      if (reqData) {
        setRequirements(reqData);
        setRequirementsLoaded(true);
      }

      // 3. Fetch Active Schemes
      const { data: schemeData } = await supabase
        .from('dealer_schemes')
        .select('*')
        .eq('status', 'Active')
        .order('end_date', { ascending: true })
        .limit(3);

      if (schemeData) setSchemes(schemeData);

    } catch (e) {
      console.warn('Failed to fetch home data:', e);
    } finally {
      setIsLoading(false);
      setRefreshing(false);
    }
  };

  const assignedCount = workQueue.filter(w => w.work_item_type === 'Follow-up').length;
  const overdueCount = workQueue.filter(w => w.priority_score === 1).length;
  const dueTodayCount = workQueue.filter(w => w.priority_score === 2).length;
  const priorityVisits = workQueue.filter(w => w.priority_score <= 2).slice(0, 3);
  const actionableFollowUps = workQueue.filter(w => w.work_item_type === 'Follow-up' && w.priority_score <= 10).slice(0, 3);
  const [nextVisit, ...morePriorityVisits] = priorityVisits;

  // A count that could not be loaded is shown as a dash, never as zero.
  const count = (n) => (queueLoaded ? String(n).padStart(2, '0') : '—');
  // Only the three newest requirements are fetched: with three, the open count is a minimum ("+").
  const openRequests = requirements.filter((r) => !CLOSED_REQUEST.includes(r.status)).length;
  const openRequestsLabel = !requirementsLoaded ? '—'
    : requirements.length < 3 ? String(openRequests).padStart(2, '0')
      : openRequests ? `${String(openRequests).padStart(2, '0')}+` : '—';
  const openCustomer = (item) => navigation.navigate('CustomerProfile', { id: item.party_id, customerName: item.customer_name });
  const openMyWork = () => navigation.navigate('My Work');
  const showBrand = () => {
    if (Platform.OS === 'android') ToastAndroid.show('Shubh Labh SalesTeam', ToastAndroid.SHORT);
  };
  const name = staffProfile?.display_name || 'Staff';

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      {isFocused && <StatusBar style="light" />}

      <View style={styles.header}>
        <TouchableOpacity style={styles.headerBtn} onPress={showBrand} onLongPress={showBrand}
          accessibilityRole="image" accessibilityLabel="Shubh Labh SalesTeam">
          <View style={styles.logoBox}>
            <Image source={require('../../assets/icon.png')} style={styles.logo} resizeMode="contain" />
          </View>
        </TouchableOpacity>
        <View style={styles.headerDivider} />
        <View style={styles.flex}>
          <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2}>Field Assist</Text>
          <View style={styles.statusLine} accessibilityLiveRegion="polite">
            <View style={[styles.statusDot, { backgroundColor: isOnline ? '#22D36B' : '#FF6B6B' }]} />
            <Text style={styles.statusText} numberOfLines={2}>{syncStatus(sync)}</Text>
          </View>
        </View>
        <TouchableOpacity style={styles.headerBtn} onPress={() => navigation.navigate('Notifications')}
          accessibilityRole="button" accessibilityLabel={`Notifications, ${unreadCount || 0} unread`}>
          <Icon name="bell-outline" size={24} color={c.onNavy} />
          {unreadCount > 0 && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{unreadCount > 99 ? '99+' : unreadCount}</Text>
            </View>
          )}
        </TouchableOpacity>
        <TouchableOpacity style={styles.headerBtn} onPress={() => navigation.navigate('Profile')}
          accessibilityRole="button" accessibilityLabel={`Profile of ${name}`}>
          <View style={styles.avatar}><Text style={styles.avatarText} maxFontSizeMultiplier={1.2}>{initials(name)}</Text></View>
        </TouchableOpacity>
      </View>
      <ScrollView
        style={styles.page}
        contentContainerStyle={styles.container}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => fetchHomeData(true)} colors={[c.blue]} />}
      >
        <View style={[styles.card, styles.greeting, elevation.level1]}>
          <Text style={styles.greetingText}>{greetingFor(now)}, {firstNameOf(staffProfile?.display_name)}</Text>
          <View style={styles.datePill}>
            <Icon name="calendar-blank-outline" size={16} color={c.text} />
            <Text style={styles.dateText}>{todayLabel(now)}</Text>
          </View>
        </View>
        {/* FA-ATTENDANCE-01: attendance is separate from the field session below */}
        <AttendanceCard />

        <FieldSessionCard />

        <View style={[styles.card, styles.quickRow, elevation.level1]}>
          <TouchableOpacity style={styles.quickBtn} onPress={() => navigation.navigate('AddCustomer')} accessibilityRole="button">
            <Icon name="account-plus-outline" size={21} color={c.text} />
            <Text style={styles.quickText}>Customer</Text>
          </TouchableOpacity>
          <View style={styles.quickDivider} />
          <TouchableOpacity style={styles.quickBtn} onPress={() => navigation.navigate('Nearby')} accessibilityRole="button">
            <Icon name="map-marker-outline" size={21} color={c.text} />
            <Text style={styles.quickText}>Nearby</Text>
          </TouchableOpacity>
          {!narrow && <View style={styles.quickDivider} />}
          <TouchableOpacity style={[styles.startVisitBtn, narrow && styles.startVisitWide]} onPress={() => navigation.navigate('Customers')} accessibilityRole="button">
            <Icon name="play-outline" size={22} color={c.onNavy} />
            <Text style={styles.startVisitText}>Start Visit</Text>
          </TouchableOpacity>
        </View>
        {isLoading ? (
          <View style={styles.loading}>
            <ActivityIndicator size="large" color={c.blue} />
            <Text style={styles.rowSub}>Loading your work…</Text>
          </View>
        ) : (
          <>
            {!queueLoaded && (
              <View style={[styles.card, styles.notice]} accessibilityLiveRegion="polite">
                <Icon name="cloud-off-outline" size={20} color={c.amber} />
                <Text style={[styles.rowSub, styles.flex]}>
                  {isOnline ? 'Your work list could not be loaded.' : 'You are offline, so your work list could not be loaded.'} Pull down to retry.
                </Text>
              </View>
            )}

            {nextVisit && (
              <View style={[styles.card, styles.nextCard, elevation.level1]}>
                <View style={styles.accent} />
                <View style={styles.nextBody}>
                  <Text style={styles.nextTitle}>Next visit</Text>
                  <Text style={styles.nextName}>{nextVisit.customer_name}</Text>
                  <Text style={[styles.rowSub, nextVisit.priority_score === 1 && { color: c.red }]}>
                    {nextVisit.priority_score === 1 ? ['Overdue', dayLabel(nextVisit.relevant_date)].filter(Boolean).join(' · ') : 'Due today'}
                  </Text>
                </View>
                <TouchableOpacity style={styles.openBtn} onPress={() => openCustomer(nextVisit)}
                  accessibilityRole="button" accessibilityLabel={`Open ${nextVisit.customer_name}`}>
                  <Icon name="navigation-variant-outline" size={20} color={c.text} />
                  <Text style={styles.openText}>Open</Text>
                </TouchableOpacity>
              </View>
            )}

            <View style={[styles.card, styles.strip, elevation.level1]}>
              <TouchableOpacity style={[styles.stripItem, styles.stripWide]} onPress={openMyWork} accessibilityRole="button"
                accessibilityLabel={`${queueLoaded ? dueTodayCount : 'Unknown'} follow-ups due today`}>
                <Icon name="phone-outline" size={20} color={c.blue} />
                <Text style={styles.stripText}><Text style={styles.bold}>{queueLoaded ? dueTodayCount : '—'}</Text> follow-ups due today</Text>
              </TouchableOpacity>
              <View style={styles.quickDivider} />
              <TouchableOpacity style={styles.stripItem} onPress={openMyWork} accessibilityRole="button"
                accessibilityLabel={`${queueLoaded ? overdueCount : 'Unknown'} overdue`}>
                <Icon name="alert-outline" size={20} color={c.red} />
                <Text style={styles.stripText}><Text style={styles.bold}>{queueLoaded ? overdueCount : '—'}</Text> overdue</Text>
              </TouchableOpacity>
            </View>

            <View style={[styles.card, styles.work, elevation.level1]}>
              <Text style={styles.workTitle} accessibilityRole="header">MY WORK</Text>
              <View style={styles.metrics}>
                <Metric first label="Assigned" value={count(assignedCount)} color={c.blue} onPress={openMyWork} />
                <Metric label="Due today" value={count(dueTodayCount)} color={c.amber} onPress={openMyWork} />
                <Metric label="Overdue" value={count(overdueCount)} color={c.red} onPress={openMyWork} />
                <Metric label="Open requests" value={openRequestsLabel} color={c.teal} onPress={() => navigation.navigate('MyOrders')} />
              </View>
            </View>

            {/* Not part of the approved layout, but nowhere else lists these: kept one tap away. */}
            <TouchableOpacity style={[styles.card, styles.moreRow]} onPress={() => setShowMore((v) => !v)}
              accessibilityRole="button" accessibilityState={{ expanded: showMore }}>
              <Text style={styles.moreText}>Schemes, follow-ups and requests</Text>
              <MaterialIcons name={showMore ? 'expand-less' : 'expand-more'} size={22} color={c.textMuted} />
            </TouchableOpacity>

            {showMore && (
              <>
                <Section title="Dairy Farmer Opportunities">
                  <Row
                    title="My Farmer Opportunities"
                    subtitle="Visit today, follow-ups, hot interest, trials & repeat orders"
                    onPress={() => navigation.navigate('MyFarmerOpportunities')}
                  />
                </Section>

                <Section title="Schemes & Rewards">
                  {schemes.length ? schemes.map((scheme) => (
                    <Row key={scheme.id} title={scheme.name} subtitle={`Valid till: ${scheme.end_date}`}
                      onPress={() => navigation.navigate('SchemeDetail', { scheme })} />
                  )) : <Text style={styles.empty}>No active schemes available.</Text>}
                </Section>

                {morePriorityVisits.length > 0 && (
                  <Section title="More priority visits">
                    {morePriorityVisits.map((item, idx) => (
                      <Row key={`visit_${idx}`} title={item.customer_name} subtitle={item.recommended_action || item.work_item_type}
                        onPress={() => openCustomer(item)} />
                    ))}
                  </Section>
                )}

                <Section title="Follow-ups" actionTitle="See All" onAction={openMyWork}>
                  {actionableFollowUps.length ? actionableFollowUps.map((item, idx) => (
                    <Row key={`fup_${idx}`} title={item.customer_name} subtitle={item.title} onPress={() => openCustomer(item)} />
                  )) : <Text style={styles.empty}>No active follow-ups.</Text>}
                </Section>

                <Section title="Recent requirements">
                  {requirements.length ? requirements.map((req, idx) => (
                    <Row key={`req_${req.id || idx}`}
                      title={req.crm_parties?.display_name || 'Customer Requirement'}
                      subtitle={`${req.product_type} - ${req.quantity} ${req.unit}`}
                      right={<Text style={styles.statusPill}>{req.status}</Text>}
                      onPress={() => navigation.navigate('CustomerProfile', { id: req.party_id, customerName: req.crm_parties?.display_name || 'Customer' })} />
                  )) : <Text style={styles.empty}>No recent requirements.</Text>}
                </Section>
              </>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.navy },
  page: { flex: 1, backgroundColor: c.page },
  container: { padding: 16, paddingBottom: 20 },
  flex: { flex: 1 },
  bold: { fontWeight: '800' },

  header: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 8, backgroundColor: c.navy },
  headerBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  logoBox: { width: 36, height: 36, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: c.card },
  logo: { width: 32, height: 32, borderRadius: 6 },
  headerDivider: { width: 1, height: 34, marginRight: 6, backgroundColor: 'rgba(255,255,255,0.25)' },
  headerTitle: { fontSize: 22, lineHeight: 27, fontWeight: 'bold', color: c.onNavy },
  statusLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  statusDot: { width: 9, height: 9, borderRadius: 5 },
  statusText: { ...typography.bodyMd, lineHeight: 18, color: c.onNavyMuted, flexShrink: 1 },
  badge: { position: 'absolute', right: 6, top: 8, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 2, alignItems: 'center', justifyContent: 'center', backgroundColor: c.red },
  badgeText: { color: c.onNavy, fontSize: 9, fontWeight: 'bold' },
  avatar: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: c.card },
  avatarText: { ...typography.labelLg, color: c.navy, fontWeight: '800' },

  card: { backgroundColor: c.card, borderRadius: rounded.md, borderWidth: 1, borderColor: c.border, marginBottom: 10 },

  greeting: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 14, paddingVertical: 12 },
  greetingText: { ...typography.headlineSm, fontWeight: 'bold', color: c.text, flexShrink: 1 },
  datePill: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: c.border, backgroundColor: c.page, borderRadius: rounded.default, paddingHorizontal: 10, paddingVertical: 6 },
  dateText: { ...typography.bodySm, color: c.text },

  quickRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4, padding: 5 },
  quickDivider: { width: 1, height: 28, backgroundColor: c.border },
  quickBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, flexGrow: 1, minHeight: 48, paddingHorizontal: 3 },
  quickText: { ...typography.labelMd, color: c.text },
  startVisitBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, flexGrow: 1.4, minHeight: 48, paddingHorizontal: 10, borderRadius: rounded.default, backgroundColor: c.green },
  startVisitWide: { flexBasis: '100%' },
  startVisitText: { ...typography.labelLg, color: c.onNavy, fontWeight: 'bold' },

  loading: { padding: 40, alignItems: 'center', gap: 8 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12 },

  nextCard: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: 12 },
  accent: { width: 4, alignSelf: 'stretch', borderRadius: 2, backgroundColor: c.blue },
  nextBody: { flex: 1, minWidth: 150 },
  nextTitle: { ...typography.labelLg, color: c.text, fontWeight: 'bold' },
  nextName: { ...typography.labelLg, color: c.text, marginTop: 2 },
  openBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 48, paddingHorizontal: 16, borderRadius: rounded.default, borderWidth: 1, borderColor: '#8C9AB3' },
  openText: { ...typography.labelLg, color: c.text },

  strip: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 },
  stripItem: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 48, paddingHorizontal: 6, paddingVertical: 6 },
  stripWide: { flex: 1.7 },
  stripText: { ...typography.bodyMd, color: c.text, flexShrink: 1 },

  work: { overflow: 'hidden' },
  workTitle: { ...typography.labelMd, fontWeight: '800', color: c.text, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 8 },
  metrics: { flexDirection: 'row', alignItems: 'stretch' },
  metric: { flex: 1, flexBasis: 0, justifyContent: 'space-between', minHeight: 68, paddingHorizontal: 5, paddingTop: 12, paddingBottom: 8 },
  metricDivider: { borderLeftWidth: 1, borderLeftColor: c.border },
  metricAccent: { position: 'absolute', top: 0, left: 0, right: 0, height: 3 },
  metricLabel: { fontSize: 11, lineHeight: 14, fontWeight: '600', color: c.text },
  metricValue: { fontSize: 22, lineHeight: 28, fontWeight: '800', marginTop: 4 },

  moreRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, paddingHorizontal: 14 },
  moreText: { ...typography.labelMd, color: c.textMuted, flexShrink: 1 },

  section: { paddingHorizontal: 14, paddingVertical: 8 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { ...typography.labelLg, color: c.text, fontWeight: 'bold', paddingVertical: 4 },
  sectionActionBox: { minHeight: 48, minWidth: 64, alignItems: 'flex-end', justifyContent: 'center' },
  sectionAction: { ...typography.labelMd, color: c.blue, fontWeight: 'bold' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingVertical: 8, borderTopWidth: 1, borderTopColor: c.border },
  rowTitle: { ...typography.labelLg, color: c.text },
  rowSub: { ...typography.bodySm, color: c.textMuted, marginTop: 2 },
  statusPill: { ...typography.labelSm, color: c.blue, backgroundColor: c.blueSoft, paddingHorizontal: 8, paddingVertical: 4, borderRadius: rounded.full, overflow: 'hidden', textTransform: 'uppercase' },
  empty: { ...typography.bodySm, color: c.textMuted, paddingVertical: 12, textAlign: 'center' },
});
