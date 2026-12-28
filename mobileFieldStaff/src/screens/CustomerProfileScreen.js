import React, { useState, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, SafeAreaView, TouchableOpacity, Linking, Image } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { colors, typography } from '../theme/tokens';
import { Button, EmptyState, BottomSheetFoundation } from '../components';
import { supabase } from '../lib/supabase';
import { useSync } from '../context/SyncContext';
import { useVisit } from '../context/VisitContext';
import { SyncService } from '../services/SyncService';
import { FarmerSurveyService } from '../services/FarmerSurveyService';
import { SURVEY_STATUS } from '../utils/farmerSurvey';
import { useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../context/AuthContext';

export function CustomerProfileScreen({ navigation, route }) {
  const { t } = useTranslation();
  const customerId = route.params?.id;
  const { isOnline } = useSync();
  const { activeVisit, startVisit } = useVisit();

  const [customer, setCustomer] = useState(null);
  const [financials, setFinancials] = useState(null);
  const [demands, setDemands] = useState([]);
  const [recentActivity, setRecentActivity] = useState([]);
  const [farmerProfile, setFarmerProfile] = useState(null);
  const [surveyDismissedLater, setSurveyDismissedLater] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [voiceActive, setVoiceActive] = useState(false);

  const fetchCustomerProfile = async () => {
    try {
      setLoading(true);
      setError(null);
      
      // Strict UUID validation to prevent 22P02 Postgres errors
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (!customerId || customerId === 'undefined' || !uuidRegex.test(String(customerId))) {
        setError(t('customers.profile.notFound') || 'Customer not found');
        setLoading(false);
        return;
      }

      const { data: custData, error: custError } = await supabase
        .from('crm_parties')
        .select('*')
        .eq('id', customerId)
        .single();

      if (custError) throw custError;
      setCustomer(custData);

      const { data: finData } = await supabase
        .from('v_customer_360')
        .select('*')
        .eq('customer_id', customerId)
        .single();
        
      if (finData) setFinancials(finData);

      // Fetch server activity logs
      const { data: actData } = await supabase
        .from('activity_logs')
        .select('*')
        .eq('entity_id', customerId)
        .order('created_at', { ascending: false })
        .limit(10);
        
      let mergedActivity = actData || [];
      const serverIds = new Set(mergedActivity.map(a => a.id));
      
      // Fetch server requirements
      const { data: reqData } = await supabase
        .from('requirements')
        .select('*')
        .eq('party_id', customerId)
        .order('created_at', { ascending: false });

      let mergedDemands = reqData || [];
      const serverReqIds = new Set(mergedDemands.map(r => r.id));
      
      // Explicitly fetch requirement_items to avoid embedded join issues
      if (mergedDemands.length > 0) {
          const reqIds = mergedDemands.map(r => r.id);
          const { data: itemsData } = await supabase
              .from('requirement_items')
              .select('*')
              .in('requirement_id', reqIds);
              
          if (itemsData && itemsData.length > 0) {
              mergedDemands.forEach(d => {
                  d.requirement_items = itemsData.filter(i => i.requirement_id === d.id);
              });
          }
      }

      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          const queue = await SyncService.getQueue(user.id);
          
          const pendingActivity = queue
            .filter(op => op.table === 'activity_logs' && op.payload?.entity_id === customerId && (op.status === 'PENDING' || op.status === 'FAILED' || op.status === 'SYNCING'))
            .map(op => ({ ...op.payload, _isPending: true, _syncStatus: op.status }))
            .filter(act => !serverIds.has(act.id));
            
          mergedActivity = [...pendingActivity, ...mergedActivity].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

          const pendingDemandItems = queue
            .filter(op => op.table === 'requirement_items' && (op.status === 'PENDING' || op.status === 'FAILED' || op.status === 'SYNCING'))
            .map(op => op.payload);

          const pendingDemands = queue
            .filter(op => op.table === 'requirements' && op.payload?.party_id === customerId && (op.status === 'PENDING' || op.status === 'FAILED' || op.status === 'SYNCING'))
            .map(op => ({ ...op.payload, _isPending: true, _syncStatus: op.status, requirement_items: pendingDemandItems.filter(i => i.requirement_id === op.payload.id) }));

          const newPendingDemands = pendingDemands.filter(req => !serverReqIds.has(req.id));

          mergedDemands = mergedDemands.map(d => {
             const pendingUpdate = pendingDemands.find(req => req.id === d.id);
             return pendingUpdate ? { ...d, ...pendingUpdate } : d;
          });

          mergedDemands.forEach(d => {
             const localItems = pendingDemandItems.filter(i => i.requirement_id === d.id);
             if (localItems.length > 0) {
                 let updatedItems = [...(d.requirement_items || [])];
                 localItems.forEach(opItem => {
                     // We check the raw queue to know the action if we want, but since pendingDemandItems are just payloads,
                     // we can just upsert by ID.
                     const existingIdx = updatedItems.findIndex(i => i.id === opItem.id);
                     if (existingIdx >= 0) {
                         // We assume it's an update, so merge it
                         updatedItems[existingIdx] = { ...updatedItems[existingIdx], ...opItem };
                     } else {
                         updatedItems.push(opItem);
                     }
                 });
                 // To handle deletions, we can look at the raw queue
                 const deleteItemOps = queue.filter(op => op.table === 'requirement_items' && op.action === 'delete' && (updatedItems.find(i => i.id === op.payload?.id)));
                 if (deleteItemOps.length > 0) {
                     const deleteIds = new Set(deleteItemOps.map(op => op.payload.id));
                     updatedItems = updatedItems.filter(i => !deleteIds.has(i.id));
                 }

                 d.requirement_items = updatedItems;
             }
          });

          mergedDemands = [...newPendingDemands, ...mergedDemands].sort((a, b) => new Date(b.created_at || b.expected_date || Date.now()) - new Date(a.created_at || a.expected_date || Date.now()));
        }
      } catch (e) {
        console.log('Error fetching local sync queue', e);
      }
      
      setRecentActivity(mergedActivity);
      setDemands(mergedDemands);
      const fp = await FarmerSurveyService.fetchFarmerProfile(customerId);
      setFarmerProfile(fp);
    } catch (err) {
      console.error(err);
      setError(err.message || 'Failed to load customer profile');
    } finally {
      setLoading(false);
    }
  };

  useFocusEffect(
    useCallback(() => {
      if (customerId) fetchCustomerProfile();
      else { setError(t('customers.profile.notFound')); setLoading(false); }
    }, [customerId])
  );

  if (loading) {
    return (
      <SafeAreaView style={styles.centerSafe}>
        <EmptyState title="Loading Profile..." message="" icon="sync" />
      </SafeAreaView>
    );
  }

  if (error || !customer) {
    return (
      <SafeAreaView style={styles.centerSafe}>
        <EmptyState title="Error" message={error} icon="error-outline" />
        <View style={{ marginTop: 16 }}><Button title="Retry" onPress={fetchCustomerProfile} /></View>
      </SafeAreaView>
    );
  }

  const formatCurrency = (val) => val ? `₹${Number(val).toLocaleString('en-IN')}` : '₹0';
  const creditLimit = financials?.crm_credit_limit_amount || 0;
  const outstanding = financials?.crm_credit_outstanding_amount || 0;
  
  // The backend might provide these in the future
  const hasGeofence = customer.latitude && customer.longitude;

  const handleStartVisit = async () => {
    if (activeVisit) {
      if (activeVisit.party_id === customer.id) {
        // Recover active visit
        navigation.navigate('VisitMode', { customerId: customer.id, customerName: customer.display_name });
      } else {
        alert(`You already have an active visit with ${activeVisit.customerName}. Please finish it first.`);
      }
      return;
    }

    try {
      await startVisit({ party_id: customer.id, customerName: customer.display_name });
      navigation.navigate('VisitMode', { customerId: customer.id, customerName: customer.display_name });
    } catch (e) {
      alert(e.message || 'Failed to start visit');
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
            <MaterialIcons name="arrow-back" size={24} color={colors.onSurface} />
          </TouchableOpacity>
          <View>
            <Text style={styles.headerSubtitle}>SHUBH LABH FIELD</Text>
            <Text style={styles.headerTitle}>Customer Detail</Text>
          </View>
        </View>
        <View style={styles.headerRight}>
          <View style={isOnline ? styles.syncBadge : styles.offlineBadge}>
            <View style={isOnline ? styles.syncDot : styles.offlineDot} />
            <Text style={isOnline ? styles.syncText : styles.offlineText}>{isOnline ? 'Online' : 'Offline'}</Text>
          </View>
          <View style={styles.userIcon}>
            <MaterialIcons name="person" size={18} color={colors.onPrimary} />
          </View>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.container}>
        {/* Hero Summary Card */}
        <View style={styles.heroCard}>
          <View style={styles.heroStripe} />
          <View style={styles.heroContent}>
            <View style={styles.heroTopRow}>
              <View style={styles.badges}>
                <View style={styles.badgePrimary}>
                  <MaterialIcons name="verified" size={13} color={colors.onPrimaryFixed} style={{marginRight: 4}} />
                  <Text style={styles.badgePrimaryText}>Active Dealer</Text>
                </View>
              </View>
              {hasGeofence && (
                <View style={styles.distanceBadge}>
                   <MaterialIcons name="my-location" size={15} color={colors.primary} />
                   <Text style={styles.distanceText}>Geofence Active</Text>
                </View>
              )}
            </View>

            <View style={styles.heroTitleContainer}>
              <Text style={styles.heroName}>{customer.display_name || 'Customer'}</Text>
            </View>

            <View style={styles.geoBlock}>
              <View style={styles.geoRow}>
                <MaterialIcons name="storefront" size={16} color={colors.primary} style={{marginRight: 6}} />
                <Text style={styles.geoText} numberOfLines={1}>{customer.city || 'No Address'}</Text>
              </View>
              <View style={styles.gstRow}>
                <Text style={styles.limitText}>Limit: {formatCurrency(creditLimit)}</Text>
              </View>
            </View>

            <View style={styles.duesBar}>
              <View>
                <Text style={styles.duesLabel}>Pending Dues / बकाया राशि</Text>
                <Text style={styles.duesAmount}>{formatCurrency(outstanding)}</Text>
              </View>
            </View>
          </View>
        </View>

        {/* Primary Action Row */}
        <View style={styles.actionSection}>
          <TouchableOpacity style={styles.startVisitBtn} onPress={handleStartVisit}>
            <View style={styles.startVisitDotContainer}>
              <View style={styles.startVisitDotPing} />
              <View style={styles.startVisitDot} />
            </View>
            <MaterialIcons name="location-on" size={22} color={colors.onPrimary} />
            <Text style={styles.startVisitText}>START VISIT (विज़िट शुरू करें)</Text>
            <Text style={styles.startVisitSub}>• GPS Auto-Checkin</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.addOrderBtn} onPress={() => navigation.navigate('QuickRequirement', { customerId: customer.id, customerName: customer.display_name, customerMobile: customer.mobile })}>
            <MaterialIcons name="add-shopping-cart" size={22} color={colors.primary} />
            <Text style={styles.addOrderBtnText}>ADD ORDER (नया ऑर्डर)</Text>
          </TouchableOpacity>

          {/* First Visit Farmer Survey Banner / Status */}
          {(() => {
            const surveyStatus = farmerProfile?.survey_status || SURVEY_STATUS.NOT_STARTED;
            const isCompleted = surveyStatus === SURVEY_STATUS.COMPLETED;
            if (isCompleted) {
              return (
                <TouchableOpacity
                  style={{ marginBottom: 12, padding: 12, borderRadius: 10, backgroundColor: '#F0FDF4', borderWidth: 1, borderColor: '#BBF7D0', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
                  onPress={() => navigation.navigate('FarmerFirstVisitSurvey', { customer })}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <MaterialIcons name="check-circle" size={18} color="#15803D" />
                    <Text style={{ fontSize: 13, fontWeight: '700', color: '#15803D' }}>
                      Farmer Profile: Completed (Update)
                    </Text>
                  </View>
                  <MaterialIcons name="chevron-right" size={20} color="#15803D" />
                </TouchableOpacity>
              );
            }
            if (surveyDismissedLater) return null;
            return (
              <View style={{ marginBottom: 14, padding: 14, borderRadius: 12, backgroundColor: '#FFFBEB', borderWidth: 1, borderColor: '#FDE68A' }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <Text style={{ fontSize: 14, fontWeight: '700', color: '#92400E', flex: 1 }}>
                    First Visit Farmer Survey – किसान की जानकारी भरें
                  </Text>
                  <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 12, backgroundColor: surveyStatus === SURVEY_STATUS.IN_PROGRESS ? '#DBEAFE' : '#FEF3C7' }}>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: surveyStatus === SURVEY_STATUS.IN_PROGRESS ? '#1D4ED8' : '#B45309' }}>
                      {surveyStatus}
                    </Text>
                  </View>
                </View>
                <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
                  <TouchableOpacity
                    style={{ flex: 1.4, backgroundColor: '#16A34A', paddingVertical: 9, borderRadius: 8, alignItems: 'center' }}
                    onPress={() => navigation.navigate('FarmerFirstVisitSurvey', { customer })}
                  >
                    <Text style={{ color: '#FFF', fontWeight: '700', fontSize: 13 }}>
                      {surveyStatus === SURVEY_STATUS.IN_PROGRESS ? 'Resume Survey' : 'Start Survey'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={{ flex: 1, backgroundColor: '#FFF', paddingVertical: 9, borderRadius: 8, alignItems: 'center', borderWidth: 1, borderColor: '#CBD5E1' }}
                    onPress={() => setSurveyDismissedLater(true)}
                  >
                    <Text style={{ color: '#475569', fontWeight: '600', fontSize: 13 }}>Complete Later</Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          })()}

          <View style={styles.quickGrid}>
            <TouchableOpacity style={styles.quickBtn} onPress={() => Linking.openURL(`tel:${customer.mobile || ''}`)}>
              <MaterialIcons name="call" size={20} color={colors.primary} />
              <Text style={styles.quickBtnText}>Call / कॉल</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.quickBtn, voiceActive && {backgroundColor: colors.error}]} onPress={() => setVoiceActive(!voiceActive)}>
              <MaterialIcons name="mic" size={20} color={voiceActive ? colors.onError : colors.error} />
              <Text style={[styles.quickBtnText, voiceActive && {color: colors.onError}]}>Voice / नोट</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Requirements / Demands Section */}
        <View style={styles.timelineSection}>
          <View style={styles.timelineHeader}>
            <Text style={styles.bentoTitle}>Demands / मांग</Text>
          </View>
          {demands.length > 0 ? (
            demands.map((req, idx) => (
              <View key={req.id || idx} style={styles.activityCard}>
                <View style={[styles.activityIconBox, {backgroundColor: colors.surfaceContainerLow}]}>
                  <MaterialIcons name="shopping-cart" size={18} color={colors.accent} />
                </View>
                <View style={styles.activityContent}>
                  <Text style={styles.activityTitle}>{req.demand_ref || req.product_type || 'Customer Demand'}</Text>
                  
                  <View style={{flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4}}>
                    <Text style={styles.activityDate}>
                      {req.created_at ? new Date(req.created_at).toLocaleDateString() : (req.expected_date || 'Pending')}
                    </Text>
                    {req._isPending ? (
                      <View style={styles.pendingTag}>
                        <MaterialIcons name={req._syncStatus === 'SYNCING' ? 'sync' : 'cloud-upload'} size={10} color={req._syncStatus === 'SYNCING' ? colors.secondary : colors.accent} />
                        <Text style={[styles.pendingTagText, req._syncStatus === 'SYNCING' && {color: colors.secondary}]}>
                          {req._syncStatus === 'SYNCING' ? 'Syncing...' : (req._syncStatus === 'FAILED' ? 'Sync Failed' : 'Pending Sync')}
                        </Text>
                      </View>
                    ) : (
                      <View style={[styles.pendingTag, {backgroundColor: colors.surfaceContainer}]}>
                         <Text style={[styles.pendingTagText, {color: colors.primary}]}>{req.status || 'New'}</Text>
                      </View>
                    )}
                  </View>

                  <View style={{marginTop: 8}}>
                    {req.requirement_items && req.requirement_items.length > 0 ? (
                      req.requirement_items.map((item, i) => (
                        <View key={item.id || i} style={styles.activityMetaRow}>
                          <View style={[styles.metaChip, {backgroundColor: colors.surfaceContainerLow, borderColor: colors.outlineVariant}]}>
                            <Text style={[styles.metaChipText, {fontWeight: 'bold', color: colors.primary}]}>{item.product_name}</Text>
                          </View>
                          <View style={styles.metaChip}>
                            <Text style={styles.metaChipText}>{item.quantity} {item.unit || 'Bags'}</Text>
                          </View>
                        </View>
                      ))
                    ) : (
                      (req.quantity || req.notes) && (
                        <View style={styles.activityMetaRow}>
                          {req.quantity ? (
                            <View style={styles.metaChip}>
                              <MaterialIcons name="inventory" size={12} color={colors.onSurfaceVariant} />
                              <Text style={styles.metaChipText}>{req.quantity} {req.unit || 'Qty'}</Text>
                            </View>
                          ) : null}
                          {req.notes ? (
                            <View style={styles.metaChip}>
                              <Text style={styles.metaChipText}>{req.notes}</Text>
                            </View>
                          ) : null}
                        </View>
                      )
                    )}
                  </View>
                </View>
              </View>
            ))
          ) : (
            <EmptyState title="No Demands" message="No demands raised for this customer yet." icon="shopping-cart" />
          )}
        </View>

        {/* Operational Radar Bento Matrix */}
        <View style={styles.bentoSection}>
          <View style={styles.bentoHeader}>
            <Text style={styles.bentoTitle}>Operational Radar</Text>
          </View>
          <EmptyState title="No Active Tasks" message="No pending tasks or requirements for this customer." icon="assignment-turned-in" />
        </View>

        {/* Recent Timeline */}
        <View style={styles.timelineSection}>
          <View style={styles.timelineHeader}>
            <Text style={styles.bentoTitle}>Recent Timeline / हालिया गतिविधियां</Text>
          </View>
          {recentActivity.length > 0 ? (
            recentActivity.map((activity, idx) => (
              <View key={activity.id || idx} style={styles.activityCard}>
                <View style={styles.activityIconBox}>
                  <MaterialIcons name="task-alt" size={18} color={colors.primary} />
                </View>
                <View style={styles.activityContent}>
                  <Text style={styles.activityTitle}>{activity.summary || 'Activity Completed'}</Text>
                  <View style={{flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4}}>
                    <Text style={styles.activityDate}>
                      {new Date(activity.created_at).toLocaleDateString()} {new Date(activity.created_at).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}
                    </Text>
                    {activity._isPending && (
                      <View style={styles.pendingTag}>
                        <MaterialIcons name={activity._syncStatus === 'SYNCING' ? 'sync' : 'cloud-upload'} size={10} color={activity._syncStatus === 'SYNCING' ? colors.secondary : colors.accent} />
                        <Text style={[styles.pendingTagText, activity._syncStatus === 'SYNCING' && {color: colors.secondary}]}>
                          {activity._syncStatus === 'SYNCING' ? 'Syncing...' : (activity._syncStatus === 'FAILED' ? 'Sync Failed' : 'Pending Sync')}
                        </Text>
                      </View>
                    )}
                  </View>
                  
                  {/* Detailed metadata bubbles */}
                  {(activity.metadata?.duration_seconds || activity.metadata?.outcomes || activity.metadata?.requirements_count > 0) && (
                    <View style={styles.activityMetaRow}>
                      {activity.metadata?.duration_seconds ? (
                         <View style={styles.metaChip}>
                           <MaterialIcons name="timer" size={12} color={colors.onSurfaceVariant} />
                           <Text style={styles.metaChipText}>{Math.floor(activity.metadata.duration_seconds / 60)}m</Text>
                         </View>
                      ) : null}
                      
                      {activity.metadata?.outcomes && Object.keys(activity.metadata.outcomes).filter(k => activity.metadata.outcomes[k]).map(out => (
                         <View key={out} style={styles.metaChip}>
                           <Text style={styles.metaChipText}>{out}</Text>
                         </View>
                      ))}

                      {activity.metadata?.requirements_count > 0 ? (
                         <View style={styles.metaChip}>
                           <MaterialIcons name="shopping-cart" size={12} color={colors.primary} />
                           <Text style={styles.metaChipText}>{activity.metadata.requirements_count} Demands</Text>
                         </View>
                      ) : null}
                    </View>
                  )}
                </View>
              </View>
            ))
          ) : (
            <EmptyState title="No Recent Activity" message="No visits or transactions recorded yet." icon="history" />
          )}
        </View>

      </ScrollView>

    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  centerSafe: { flex: 1, backgroundColor: colors.background, justifyContent: 'center', alignItems: 'center' },
  container: { padding: 16, paddingBottom: 100 },
  header: { height: 64, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, backgroundColor: colors.background },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  backBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  headerSubtitle: { ...typography.labelSm, color: colors.onSurfaceVariant },
  headerTitle: { ...typography.headlineSm, fontWeight: 'bold', color: colors.onSurface },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  syncBadge: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surfaceContainer, paddingHorizontal: 8, height: 32, borderRadius: 16, gap: 4 },
  syncDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
  syncText: { ...typography.labelSm, color: colors.primary },
  offlineBadge: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surfaceContainer, paddingHorizontal: 8, height: 32, borderRadius: 16, gap: 4 },
  offlineDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.error },
  offlineText: { ...typography.labelSm, color: colors.error },
  userIcon: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  heroCard: { backgroundColor: colors.surface, borderRadius: 12, overflow: 'hidden', elevation: 2, marginBottom: 16 },
  heroStripe: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 8, backgroundColor: colors.primary },
  heroContent: { padding: 16, paddingLeft: 20 },
  heroTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 },
  badges: { flexDirection: 'row', gap: 6 },
  badgePrimary: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surfaceContainer, paddingHorizontal: 10, paddingVertical: 2, borderRadius: 12 },
  badgePrimaryText: { ...typography.labelSm, color: colors.primary, fontWeight: 'bold' },
  distanceBadge: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surfaceContainerLow, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, gap: 4 },
  distanceText: { ...typography.labelSm, color: colors.primary, fontWeight: 'bold' },
  heroTitleContainer: { marginBottom: 12 },
  heroName: { ...typography.headlineMd, color: colors.onSurface, lineHeight: 28 },
  geoBlock: { backgroundColor: colors.surfaceContainer, borderRadius: 8, padding: 8, marginBottom: 12 },
  geoRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
  geoText: { ...typography.bodySm, color: colors.onSurfaceVariant, flex: 1 },
  gstRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  limitText: { ...typography.labelSm, color: colors.accent, fontWeight: 'bold' },
  duesBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: colors.surfaceContainerLow, padding: 10, borderRadius: 8 },
  duesLabel: { ...typography.labelSm, color: colors.error, textTransform: 'uppercase' },
  duesAmount: { fontFamily: 'Inter', fontSize: 26, fontWeight: '800', color: colors.error, marginTop: 2 },
  actionSection: { marginBottom: 16 },
  addOrderBtn: { width: '100%', height: 52, backgroundColor: colors.surfaceContainerLow, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', elevation: 1, marginBottom: 8, borderWidth: 1, borderColor: colors.primary },
    addOrderBtnText: { ...typography.labelLg, color: colors.primary, fontWeight: 'bold', marginLeft: 8 },
    startVisitBtn: { width: '100%', height: 52, backgroundColor: colors.primary, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', elevation: 2, marginBottom: 8 },
  startVisitDotContainer: { relative: true, width: 12, height: 12, marginRight: 4, alignItems: 'center', justifyContent: 'center' },
  startVisitDotPing: { position: 'absolute', width: 12, height: 12, borderRadius: 6, backgroundColor: colors.onPrimary, opacity: 0.75 },
  startVisitDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: colors.onPrimary },
  startVisitText: { ...typography.labelLg, color: colors.onPrimary, fontWeight: 'bold', marginLeft: 4 },
  startVisitSub: { fontSize: 12, color: 'rgba(255,255,255,0.8)', marginLeft: 4 },
  quickGrid: { flexDirection: 'row', gap: 6 },
  quickBtn: { flex: 1, height: 52, backgroundColor: colors.surface, borderRadius: 12, alignItems: 'center', justifyContent: 'center', elevation: 1 },
  quickBtnText: { ...typography.labelSm, color: colors.onSurface, marginTop: 2 },
  bentoSection: { marginBottom: 16 },
  bentoHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, paddingHorizontal: 4 },
  bentoTitle: { ...typography.labelSm, color: colors.onSurfaceVariant, fontWeight: 'bold', textTransform: 'uppercase' },
  timelineSection: { marginBottom: 24 },
  timelineHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, paddingHorizontal: 4 },
  activityCard: { flexDirection: 'row', backgroundColor: colors.surface, borderRadius: 12, padding: 12, marginBottom: 8, elevation: 1 },
  activityIconBox: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.surfaceContainer, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  activityContent: { flex: 1, justifyContent: 'center' },
  activityTitle: { ...typography.labelLg, color: colors.onSurface, fontWeight: 'bold' },
  activityDate: { ...typography.bodySm, color: colors.onSurfaceVariant },
  pendingTag: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surfaceContainerLow, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, gap: 2 },
  pendingTagText: { fontSize: 10, color: colors.accent, fontWeight: 'bold' },
  activityMetaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  metaChip: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surfaceContainerLow, borderWidth: 1, borderColor: colors.outlineVariant, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 16, gap: 4 },
  metaChipText: { fontSize: 10, color: colors.onSurfaceVariant },
  sheetContent: { flex: 1 },
  sheetContextBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: colors.surfaceContainer, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, marginBottom: 16 },
  sheetContextTitle: { ...typography.labelSm, color: colors.primary, fontWeight: 'bold' },
  sheetContextName: { ...typography.labelMd, color: colors.onSurface, fontWeight: 'bold' },
  sheetCancelBtn: { flex: 1, height: 52, backgroundColor: colors.surfaceContainer, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  sheetCancelBtnText: { ...typography.labelLg, color: colors.onSurface, fontWeight: '600' },
});
