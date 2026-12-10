import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, Alert } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { typography, rounded, elevation, homeColors } from '../theme/tokens';
import { supabase } from '../lib/supabase';
import { SyncService } from '../services/SyncService';
import { startBackgroundLocationTracking, stopBackgroundLocationTracking, getDestinationStateKey } from '../services/BackgroundLocationService';
import { useAuth } from '../context/AuthContext';
import AsyncStorage from '@react-native-async-storage/async-storage';

const SESSION_STORAGE_KEY = '@active_field_session';

const generateId = () => {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    const r = Math.random() * 16 | 0, v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
};

export function FieldSessionCard() {
  const { session } = useAuth();
  const [activeSession, setActiveSession] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isProcessing, setIsProcessing] = useState(false);

  useEffect(() => {
    if (session?.user?.id) {
      loadSession();
    }
  }, [session?.user?.id]);

  const loadSession = async () => {
    setIsLoading(true);
    try {
      // Check local storage first for offline capability
      const localStr = await AsyncStorage.getItem(SESSION_STORAGE_KEY);
      if (localStr) {
        setActiveSession(JSON.parse(localStr));
      } else {
        // Fallback to online check if possible
        if (SyncService.getNetworkStatus && await SyncService.getNetworkStatus()) {
            const { data, error } = await supabase
              .from('staff_tracking_sessions')
              .select('*')
              .eq('staff_id', session.user.id)
              .eq('status', 'OPEN')
              .limit(1);
            
            if (data && data.length > 0) {
              setActiveSession(data[0]);
              await AsyncStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(data[0]));
            }
        }
      }
    } catch (e) {
      console.warn('Failed to load field session:', e);
    } finally {
      setIsLoading(false);
    }
  };

  const getLocation = async () => {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission Denied', 'Location permission is required to start a field session.');
      return null;
    }
    const providerStatus = await Location.getProviderStatusAsync();
    if (!providerStatus.locationServicesEnabled) {
      Alert.alert('Location Disabled', 'Please enable location services.');
      return null;
    }
    
    let latestLoc = null;
    try {
      latestLoc = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 10000))
      ]);
    } catch (e) {
      console.warn("Could not get current position, falling back to last known", e);
      latestLoc = await Location.getLastKnownPositionAsync();
    }
    
    if (!latestLoc) {
       Alert.alert('Error', 'GPS location unavailable.');
       return null;
    }
    
    const locationAgeMs = Date.now() - latestLoc.timestamp;
    // FM-LOCATION-FIX-01: Strict 60-second freshness rule for tracking
    if (locationAgeMs > 60000) {
       Alert.alert('Error', 'Fresh GPS location unavailable (cache is stale). Please step outside or wait for better signal.');
       return null;
    }
    
    return latestLoc;
  };

  const handleStartSession = async () => {
    if (activeSession) return;
    setIsProcessing(true);
    
    try {
      const loc = await getLocation();
      if (!loc) {
        setIsProcessing(false);
        return; // Failed to get location
      }

      const sessionId = generateId();
      const nowIso = new Date().toISOString();
      const businessDate = nowIso.split('T')[0];

      const newSession = {
        id: sessionId,
        staff_id: session.user.id,
        business_date: businessDate,
        started_at: nowIso,
        started_latitude: loc.coords.latitude,
        started_longitude: loc.coords.longitude,
        started_accuracy: loc.coords.accuracy,
        status: 'OPEN'
      };

      await SyncService.enqueueOperation('staff_tracking_sessions', newSession, session.user.id, 'insert');
      await AsyncStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(newSession));
      await AsyncStorage.setItem(getDestinationStateKey(session.user.id), JSON.stringify({
        type: 'DAY_START',
        referenceId: sessionId,
        latitude: loc.coords.latitude,
        longitude: loc.coords.longitude,
        timestamp: nowIso,
        distanceAtDestination: 0,
        tracking_session_id: sessionId
      }));
      setActiveSession(newSession);

      // Start background tracking for GPS points (FM-02)
      try {
        await startBackgroundLocationTracking(session.user.id);
      } catch (trackErr) {
        console.warn("Background tracking start failed", trackErr);
      }

    } catch (e) {
      Alert.alert('Error', 'Failed to start session: ' + e.message);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleEndSession = async () => {
    if (!activeSession) return;
    setIsProcessing(true);
    
    try {
      let endLoc = null;
      try {
        endLoc = await getLocation();
      } catch (e) {
        console.warn("End location failed");
      }

      const nowIso = new Date().toISOString();
      const updatedSession = {
        id: activeSession.id,
        ended_at: nowIso,
        ended_latitude: endLoc?.coords?.latitude || null,
        ended_longitude: endLoc?.coords?.longitude || null,
        ended_accuracy: endLoc?.coords?.accuracy || null,
        status: 'CLOSED'
      };

      await SyncService.enqueueOperation('staff_tracking_sessions', updatedSession, session.user.id, 'update');
      await AsyncStorage.removeItem(SESSION_STORAGE_KEY);
      await AsyncStorage.removeItem(getDestinationStateKey(session.user.id));
      setActiveSession(null);

      // Stop background tracking (FM-02)
      try {
        await stopBackgroundLocationTracking();
      } catch (trackErr) {
        console.warn("Background tracking stop failed", trackErr);
      }

    } catch (e) {
      Alert.alert('Error', 'Failed to end session: ' + e.message);
    } finally {
      setIsProcessing(false);
    }
  };

  if (isLoading) {
    return (
      <View style={[styles.card, elevation.level2, styles.center]}>
        <ActivityIndicator size="small" color={homeColors.onNavy} />
      </View>
    );
  }

  if (activeSession) {
    const startedTime = new Date(activeSession.started_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return (
      <View style={[styles.card, elevation.level2]}>
        <View style={styles.header}>
          <View style={styles.dot} />
          <View style={styles.headerText}>
            <Text style={styles.title}>Field session active</Text>
            <Text style={styles.subtitle}>Started: {startedTime}</Text>
          </View>
        </View>
        <TouchableOpacity
          style={styles.endBtn}
          onPress={handleEndSession}
          disabled={isProcessing}
          accessibilityRole="button"
          accessibilityState={{ disabled: isProcessing, busy: isProcessing }}
        >
          {isProcessing ? <ActivityIndicator size="small" color={homeColors.navy} /> : <Text style={styles.endBtnText}>END FIELD SESSION</Text>}
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={[styles.card, elevation.level2]}>
      <View style={styles.header}>
        <MaterialCommunityIcons name="map-outline" size={24} color={homeColors.onNavy} />
        <View style={styles.divider} />
        <View style={styles.headerText}>
          <Text style={styles.title}>Field work plan</Text>
          <Text style={styles.subtitle}>Plan routes, log visits, and keep moving.</Text>
        </View>
      </View>
      <TouchableOpacity
        style={styles.startBtn}
        onPress={handleStartSession}
        disabled={isProcessing}
        accessibilityRole="button"
        accessibilityState={{ disabled: isProcessing, busy: isProcessing }}
      >
        {isProcessing ? <ActivityIndicator size="small" color={homeColors.onNavy} /> : <Text style={styles.startBtnText}>START FIELD SESSION</Text>}
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: homeColors.navyDeep, borderRadius: rounded.md, borderTopWidth: 3, borderTopColor: homeColors.blue, padding: 12, marginBottom: 10 },
  center: { alignItems: 'center', justifyContent: 'center', minHeight: 120 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10 },
  divider: { width: 1, alignSelf: 'stretch', backgroundColor: 'rgba(255,255,255,0.22)' },
  headerText: { flex: 1 },
  title: { ...typography.labelLg, fontSize: 16, fontWeight: 'bold', color: homeColors.onNavy },
  subtitle: { ...typography.bodySm, color: homeColors.onNavyMuted, marginTop: 2 },
  dot: { width: 12, height: 12, borderRadius: 6, backgroundColor: '#34D058' },
  startBtn: { minHeight: 48, paddingVertical: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: homeColors.blue, borderRadius: rounded.md },
  startBtnText: { ...typography.labelLg, color: homeColors.onNavy, fontWeight: 'bold' },
  endBtn: { minHeight: 48, paddingVertical: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: homeColors.onNavy, borderRadius: rounded.md },
  endBtnText: { ...typography.labelLg, color: homeColors.navy, fontWeight: 'bold' },
});
