import React, { useEffect } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, Platform, ToastAndroid } from 'react-native';
import { MaterialIcons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { colors, typography, rounded, elevation, homeColors } from '../theme/tokens';
import { useAttendance } from '../hooks/useAttendance';
import { formatIstTime, formatDuration } from '../utils/attendance';

export const ATTENDANCE_STATUS_META = {
  NOT_CHECKED_IN: { label: 'Not Checked In', icon: 'schedule', color: colors.onSurfaceVariant, bg: colors.surfaceContainer },
  WORKING: { label: 'Working', icon: 'work', color: colors.primary, bg: colors.primaryContainer },
  CHECKED_OUT: { label: 'Checked Out', icon: 'task-alt', color: colors.secondary, bg: colors.secondaryContainer },
  ON_LEAVE: { label: 'On Leave', icon: 'beach-access', color: '#8a5a00', bg: colors.tertiaryContainer },
  SETUP_PENDING: { label: 'Attendance Unavailable', icon: 'cloud-off', color: colors.onSurfaceVariant, bg: colors.surfaceContainer },
};

const SYNC_TEXT = {
  PENDING: { text: 'Saved on this device · waiting to upload', color: colors.status.pending.text, icon: 'cloud-queue' },
  RETRYING: { text: 'Upload retrying', color: colors.status.pending.text, icon: 'sync-problem' },
  SYNCING: { text: 'Uploading…', color: colors.secondary, icon: 'cloud-upload' },
  FAILED: { text: 'Upload failed', color: colors.error, icon: 'error-outline' },
  UNCONFIRMED: { text: 'Not yet confirmed by server', color: colors.status.pending.text, icon: 'help-outline' },
};

/** Shows the real queue/server state of an attendance action. Hidden once SYNCED. */
export function AttendanceSyncNote({ label, sync }) {
  if (!sync || sync.state === 'SYNCED') return null;
  const meta = SYNC_TEXT[sync.state];
  if (!meta) return null;
  return (
    <View style={styles.syncRow} accessibilityLiveRegion="polite">
      <MaterialIcons name={meta.icon} size={14} color={meta.color} />
      <Text style={[styles.syncText, { color: meta.color }]} numberOfLines={2}>
        {label}: {meta.text}{sync.error ? ` — ${sync.error}` : ''}
      </Text>
    </View>
  );
}

export function AttendanceMessage({ message }) {
  if (!message) return null;
  const color = message.type === 'success' ? colors.primary : message.type === 'error' ? colors.error : colors.status.pending.text;
  const bg = message.type === 'success' ? colors.primaryContainer : message.type === 'error' ? colors.errorContainer : colors.tertiaryContainer;
  const icon = message.type === 'success' ? 'check-circle' : message.type === 'error' ? 'error' : 'info';
  return (
    <View style={[styles.messageBox, { backgroundColor: bg }]} accessibilityLiveRegion="polite">
      <MaterialIcons name={icon} size={18} color={color} />
      <Text style={[styles.messageText, { color }]}>{message.text}</Text>
    </View>
  );
}

// Line icons for the compact home card; the Attendance screen keeps ATTENDANCE_STATUS_META.
const CARD_ICONS = {
  NOT_CHECKED_IN: 'clock-outline',
  WORKING: 'briefcase-outline',
  CHECKED_OUT: 'check-circle-outline',
  ON_LEAVE: 'beach',
  SETUP_PENDING: 'cloud-off-outline',
};

/** Home / Command Center attendance card. Distinct from FieldSessionCard. */
export function AttendanceCard() {
  const navigation = useNavigation();
  const { loading, processing, message, view, record, workedSeconds, today, sessions, currentSession, checkIn, checkOut } = useAttendance();

  // On Android a success is confirmed by toast; pending and error messages stay in the card.
  const toasted = Platform.OS === 'android' && message?.type === 'success';
  useEffect(() => {
    if (toasted) ToastAndroid.show(message.text, ToastAndroid.SHORT);
  }, [message]);

  if (loading || !view) {
    return (
      <View style={[styles.card, elevation.level1, styles.center]}>
        <ActivityIndicator size="small" color={homeColors.blue} />
      </View>
    );
  }

  const meta = ATTENDANCE_STATUS_META[view.status];
  // In session mode "Checked in" refers to the current session; the day still starts at the first check-in.
  const checkInTime = formatIstTime(currentSession?.check_in_at || record?.check_in_at);
  const dayStartTime = formatIstTime(record?.check_in_at);
  const sessionsNote = sessions.length > 1 ? ` · ${sessions.length} sessions` : '';
  const checkOutTime = formatIstTime(record?.check_out_at);
  const duration = formatDuration(workedSeconds);

  const headline = view.status === 'WORKING' ? `Checked in · ${checkInTime}`
    : view.status === 'CHECKED_OUT' ? `Checked out · ${checkOutTime}` : meta.label;
  const detail = view.status === 'WORKING' ? `Working ${duration || '0m'}${sessionsNote}`
    : view.status === 'CHECKED_OUT' ? `${dayStartTime} – ${checkOutTime} · ${sessionsNote ? 'Worked' : 'Total'} ${duration || '—'}${sessionsNote}`
      : view.status === 'ON_LEAVE' ? 'Approved leave today. No check-in required.'
        : view.status === 'SETUP_PENDING' ? 'Attendance is not enabled on the server yet. Contact your administrator.'
          : view.status === 'NOT_CHECKED_IN' && today?.pendingLeaveToday ? 'Leave request for today is pending approval.' : null;
  const tone = view.status === 'WORKING' || view.status === 'CHECKED_OUT'
    ? { color: homeColors.green, bg: homeColors.greenSoft }
    : view.status === 'ON_LEAVE' ? { color: homeColors.amber, bg: homeColors.amberSoft }
      : { color: homeColors.textMuted, bg: homeColors.blueSoft };

  return (
    <View style={[styles.card, { borderTopWidth: 3, borderTopColor: tone.color }, elevation.level1]}>
      <View style={styles.row}>
        <TouchableOpacity
          style={styles.summary}
          onPress={() => navigation.navigate('Attendance')}
          accessibilityRole="button"
          accessibilityLabel={`Attendance: ${headline}. Open attendance details`}
        >
          <View style={[styles.iconBox, { backgroundColor: tone.bg }]}>
            <MaterialCommunityIcons name={CARD_ICONS[view.status]} size={22} color={tone.color} />
          </View>
          <View style={styles.divider} />
          <View style={styles.summaryText}>
            <Text style={[styles.headline, { color: tone.color }]}>{headline}</Text>
            {detail ? <Text style={styles.detail}>{detail}</Text> : null}
          </View>
        </TouchableOpacity>

        {(view.canCheckIn || view.canCheckOut) && (
          <TouchableOpacity
            style={[styles.primaryBtn, view.isRecheckIn && styles.primaryBtnNarrow, processing && styles.btnDisabled]}
            onPress={view.canCheckIn ? checkIn : checkOut}
            disabled={processing}
            accessibilityRole="button"
            accessibilityState={{ disabled: processing, busy: processing }}
          >
            {processing
              ? <ActivityIndicator size="small" color={homeColors.onNavy} />
              : <Text style={styles.primaryBtnText}>{view.canCheckIn ? (view.isRecheckIn ? 'CHECK IN AGAIN' : 'CHECK IN') : 'CHECK OUT'}</Text>}
          </TouchableOpacity>
        )}
      </View>

      <AttendanceSyncNote label="Check-in" sync={today?.checkInSync} />
      <AttendanceSyncNote label="Check-out" sync={today?.checkOutSync} />
      <AttendanceMessage message={toasted ? null : message} />
    </View>
  );
}
const styles = StyleSheet.create({
  card: { backgroundColor: homeColors.card, borderRadius: rounded.md, padding: 12, marginBottom: 10, borderWidth: 1, borderColor: homeColors.border },
  center: { alignItems: 'center', justifyContent: 'center', minHeight: 72 },
  // The button drops under the status on narrow screens or with large text.
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  // Grows far faster than the button, which therefore stays compact on the same line and fills it when wrapped.
  summary: { flexDirection: 'row', alignItems: 'center', gap: 8, flexGrow: 100, flexShrink: 1, flexBasis: 188, minHeight: 48 },
  summaryText: { flex: 1 },
  divider: { width: 1, alignSelf: 'stretch', marginVertical: 4, backgroundColor: homeColors.border },
  iconBox: { width: 36, height: 36, borderRadius: rounded.md, alignItems: 'center', justifyContent: 'center' },
  headline: { ...typography.bodyMd, fontSize: 13, fontWeight: 'bold' },
  detail: { ...typography.bodySm, color: homeColors.textMuted, marginTop: 2 },
  syncRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6 },
  syncText: { ...typography.bodySm, flex: 1 },
  messageBox: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 10, borderRadius: rounded.default, marginTop: 10 },
  messageText: { ...typography.bodySm, flex: 1 },
  primaryBtn: { paddingHorizontal: 12, paddingVertical: 12, alignItems: 'center', justifyContent: 'center', flexGrow: 1, minHeight: 48, minWidth: 104, maxWidth: '100%', backgroundColor: homeColors.blue, borderRadius: rounded.md },
  // "CHECK IN AGAIN" takes two lines, so the check-out time beside it stays on one.
  primaryBtnNarrow: { minWidth: 86, flexBasis: 86, paddingHorizontal: 4 },
  btnDisabled: { opacity: 0.6 },
  primaryBtnText: { ...typography.labelMd, color: homeColors.onNavy, fontWeight: 'bold', textAlign: 'center' },
});