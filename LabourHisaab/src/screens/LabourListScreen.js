// LabourListScreen for LabourHisaab
// Labourer Management: Add, Rename, Toggle Active/Inactive, Search, Stable IDs

import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Modal,
  Alert,
  ActivityIndicator,
} from 'react-native';
import {
  Search,
  UserPlus,
  Edit2,
  Power,
  ChevronRight,
  Phone,
  Check,
  X,
  Users,
  ShieldAlert,
} from 'lucide-react-native';
import theme from '../constants/theme';
import Header from '../components/Header';
import EmptyState from '../components/EmptyState';
import { useLabourHisaab } from '../context/LabourHisaabContext';
import { formatRupees } from '../utils/shareWhatsApp';
import { formatHindiDate } from '../utils/dates';

export default function LabourListScreen({ navigation }) {
  const {
    labourers,
    addLabourer,
    renameLabourer,
    toggleLabourerStatus,
    isLabourerActiveOnDate,
    selectedDate,
    getLabourerStatement,
    selectedMonth,
    contractorName,
  } = useLabourHisaab();

  // Helper: Get labourer active status for the currently selected working date
  const getLabActive = (lab) => {
    return typeof isLabourerActiveOnDate === 'function'
      ? isLabourerActiveOnDate(lab.id, selectedDate)
      : lab.isActive;
  };

  const activeCount = useMemo(() => {
    return labourers.filter(l => getLabActive(l)).length;
  }, [labourers, selectedDate, isLabourerActiveOnDate]);

  const inactiveCount = labourers.length - activeCount;

  // Search and filter states
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('active'); // 'all' | 'active' | 'inactive'

  // Modals state
  const [showAddModal, setShowAddModal] = useState(false);
  const [showRenameModal, setShowRenameModal] = useState(false);
  const [targetLabourer, setTargetLabourer] = useState(null);

  // Form states for Add Labourer
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newRole, setNewRole] = useState('सामान्य मजदूर');
  const [newNotes, setNewNotes] = useState('');
  const [newIsActive, setNewIsActive] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [togglingIds, setTogglingIds] = useState({});

  // Form state for Rename
  const [renameValue, setRenameValue] = useState('');

  // Auto-generated Labourer Code Preview (LH-LAB-XXX)
  const previewLabourerCode = useMemo(() => {
    let maxNum = 0;
    (labourers || []).forEach(l => {
      const match = String(l.id).match(/LH_LAB_(\d+)/i);
      if (match) {
        const num = parseInt(match[1], 10);
        if (num > maxNum) maxNum = num;
      }
    });
    return `LH_LAB_${String(maxNum + 1).padStart(3, '0')}`;
  }, [labourers]);

  // Filtered labourers
  const filteredLabourers = useMemo(() => {
    return labourers.filter((lab) => {
      const isLabActive = getLabActive(lab);

      // Status filter
      if (statusFilter === 'active' && !isLabActive) return false;
      if (statusFilter === 'inactive' && isLabActive) return false;

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchName = lab.name.toLowerCase().includes(q);
        const matchId = lab.id.toLowerCase().includes(q);
        const matchPhone = (lab.phone || '').includes(q);
        const matchRole = (lab.role || '').toLowerCase().includes(q);
        return matchName || matchId || matchPhone || matchRole;
      }
      return true;
    });
  }, [labourers, statusFilter, searchQuery, selectedDate, isLabourerActiveOnDate]);

  // Handler: Add Labourer (Preserves inputs on failure; enforces duplicate check)
  const handleAddLabourerSubmit = async () => {
    if (!newName.trim()) {
      Alert.alert('त्रुटि', 'कृपया मजदूर का नाम दर्ज करें।');
      return;
    }
    setIsSubmitting(true);
    try {
      const created = await addLabourer({
        name: newName,
        phone: newPhone,
        role: newRole,
        notes: newNotes,
        isActive: newIsActive,
        joinDate: selectedDate,
        localCode: previewLabourerCode,
      });
      setNewName('');
      setNewPhone('');
      setNewNotes('');
      setNewIsActive(true);
      setShowAddModal(false);
      Alert.alert('सफलता', `${created.name} (कोड: ${created.id}) को सफलतापूर्वक जोड़ दिया गया।`);
    } catch (err) {
      console.error('[LH-MAZDOOR] Add labourer error:', err);
      Alert.alert('पंजीकरण विफल', err?.message || 'मजदूर को जोड़ने में त्रुटि हुई।');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handler: Open Rename Modal
  const handleOpenRename = (lab) => {
    setTargetLabourer(lab);
    setRenameValue(lab.name);
    setShowRenameModal(true);
  };

  // Handler: Save Rename (STRICT: Stable ID preserved)
  const handleRenameSubmit = () => {
    if (!renameValue.trim()) {
      Alert.alert('त्रुटि', 'कृपया वैध नाम दर्ज करें।');
      return;
    }
    renameLabourer(targetLabourer.id, renameValue);
    setShowRenameModal(false);
    Alert.alert('नाम अपडेट हुआ', `मजदूर का नाम बदलकर "${renameValue.trim()}" कर दिया गया। आईडी (${targetLabourer.id}) व इतिहास सुरक्षित है।`);
  };

  // Handler: Direct Active/Inactive Toggle (LH-LABOUR-LIFECYCLE-FIX-03 / LH-LABOUR-STATUS-MAPPING-FIX-01)
  const handleToggleStatus = async (lab) => {
    if (togglingIds[lab.id]) return; // Prevent duplicate rapid requests for this same labourer
    if (lab.joinDate && selectedDate < lab.joinDate) {
      Alert.alert(
        'अमान्य तारीख',
        `${lab.name} का कार्य प्रारंभ ${formatHindiDate(lab.joinDate)} से है। इससे पूर्व की तारीख पर स्थिति नहीं बदली जा सकती।`
      );
      return;
    }
    setTogglingIds(prev => ({ ...prev, [lab.id]: true }));
    try {
      const nextActive = await toggleLabourerStatus(lab.id, selectedDate);
      Alert.alert(
        'स्थिति अपडेट सफल',
        `${lab.name} को ${formatHindiDate(selectedDate)} के लिए ${nextActive ? 'सक्रिय' : 'निष्क्रिय'} कर दिया गया।`
      );
    } catch (err) {
      console.error('[LH-MAZDOOR] Status toggle error:', err);
      Alert.alert('स्थिति अपडेट विफल', err?.message || 'मजदूर की स्थिति अपडेट नहीं हो सकी।');
    } finally {
      setTogglingIds(prev => {
        const next = { ...prev };
        delete next[lab.id];
        return next;
      });
    }
  };

  return (
    <View style={styles.container}>
      {/* Header */}
      <Header
        title="मज़दूर प्रबंधन"
        subtitle={`${activeCount} सक्रिय मजदूर | ${formatHindiDate(selectedDate)}`}
        showSettings={false}
      />

      <View style={styles.content}>
        {/* Search Bar */}
        <View style={styles.searchContainer}>
          <Search size={18} color={theme.colors.textSecondary} />
          <TextInput
            style={styles.searchInput}
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="नाम, कोड या मोबाइल से खोजें..."
            placeholderTextColor={theme.colors.textMuted}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')}>
              <X size={16} color={theme.colors.textSecondary} />
            </TouchableOpacity>
          )}
        </View>

        {/* Filter Chips & Add Button Row */}
        <View style={styles.filterActionRow}>
          <View style={styles.filterChipsRow}>
            <TouchableOpacity
              style={[styles.filterChip, statusFilter === 'active' && styles.filterChipActive]}
              onPress={() => setStatusFilter('active')}
            >
              <Text
                style={[
                  styles.filterChipText,
                  statusFilter === 'active' && styles.filterChipTextActive,
                ]}
              >
                सक्रिय ({activeCount})
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.filterChip, statusFilter === 'all' && styles.filterChipActive]}
              onPress={() => setStatusFilter('all')}
            >
              <Text
                style={[
                  styles.filterChipText,
                  statusFilter === 'all' && styles.filterChipTextActive,
                ]}
              >
                सभी ({labourers.length})
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.filterChip, statusFilter === 'inactive' && styles.filterChipActive]}
              onPress={() => setStatusFilter('inactive')}
            >
              <Text
                style={[
                  styles.filterChipText,
                  statusFilter === 'inactive' && styles.filterChipTextActive,
                ]}
              >
                निष्क्रिय ({inactiveCount})
              </Text>
            </TouchableOpacity>
          </View>

          {/* Add Labourer Button */}
          <TouchableOpacity
            style={styles.addLabourerBtn}
            onPress={() => setShowAddModal(true)}
            activeOpacity={0.8}
          >
            <UserPlus size={16} color="#FFF" />
            <Text style={styles.addLabourerBtnText}>+ नया मजदूर</Text>
          </TouchableOpacity>
        </View>

        {/* Labourers List */}
        <ScrollView
          style={styles.listScrollView}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
        >
          {filteredLabourers.length === 0 ? (
            <EmptyState
              title="कोई मजदूर नहीं मिला"
              subtitle="खोज शब्द बदलें या नया मजदूर जोड़ें"
              buttonText="नया मजदूर जोड़ें"
              onPressButton={() => setShowAddModal(true)}
              icon={Users}
            />
          ) : (
            filteredLabourers.map((lab) => {
              const statement = getLabourerStatement(lab.id, selectedMonth);
              const isLabActive = getLabActive(lab);
              return (
                <View
                  key={lab.id}
                  style={[styles.labourerCard, !isLabActive && styles.inactiveCard]}
                >
                  {/* Card Main Info Row (Navigates to Detail Screen) */}
                  <TouchableOpacity
                    style={styles.cardMainRow}
                    onPress={() => navigation.navigate('LabourDetailScreen', { labourerId: lab.id })}
                    activeOpacity={0.7}
                  >
                    {/* Avatar Circle */}
                    <View
                      style={[
                        styles.avatarCircle,
                        { backgroundColor: isLabActive ? lab.avatarColor : '#94A3B8' },
                      ]}
                    >
                      <Text style={styles.avatarInitials}>
                        {lab.name.slice(0, 2).trim()}
                      </Text>
                    </View>

                    {/* Labourer Info */}
                    <View style={styles.labourerDetails}>
                      <View style={styles.nameIdRow}>
                        <Text style={styles.labourerNameText}>{lab.name}</Text>
                        <View style={styles.idBadge}>
                          <Text style={styles.idBadgeText}>{lab.id}</Text>
                        </View>
                      </View>

                      <View style={styles.metaRow}>
                        <Text style={styles.roleText}>{lab.role}</Text>
                        {lab.phone && (
                          <View style={styles.phoneChip}>
                            <Phone size={10} color={theme.colors.textSecondary} />
                            <Text style={styles.phoneText}>{lab.phone}</Text>
                          </View>
                        )}
                      </View>

                      {/* Month Earnings / Balance Snapshot */}
                      <View style={styles.balanceSnapshotRow}>
                        <Text style={styles.balanceSnapshotText}>
                          कमाई: {formatRupees(statement.totalLabourEarned)} | भुगतान: {formatRupees(statement.totalAmountPaid)}
                        </Text>
                        <Text
                          style={[
                            styles.balanceText,
                            statement.remainingBalance > 0
                              ? styles.balanceDueText
                              : styles.balanceClearText,
                          ]}
                        >
                          बकाया: {formatRupees(statement.remainingBalance)}
                        </Text>
                      </View>
                    </View>

                    <ChevronRight size={18} color={theme.colors.textMuted} />
                  </TouchableOpacity>

                  {/* Actions Bar (Clean sibling View — No Touchable nesting) */}
                  <View style={styles.cardActionsBar}>
                    {/* Active/Inactive Toggle with debounce and loading indicator */}
                    <TouchableOpacity
                      style={[
                        styles.actionPill,
                        isLabActive ? styles.statusActivePill : styles.statusInactivePill,
                        togglingIds[lab.id] && styles.actionPillBusy,
                      ]}
                      onPress={() => handleToggleStatus(lab)}
                      disabled={Boolean(togglingIds[lab.id])}
                      activeOpacity={0.7}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      accessibilityRole="button"
                      accessibilityLabel={`${lab.name} को ${isLabActive ? 'निष्क्रिय' : 'सक्रिय'} करें`}
                    >
                      {togglingIds[lab.id] ? (
                        <ActivityIndicator
                          size="small"
                          color={isLabActive ? theme.colors.successDark : '#4B5563'}
                          style={{ marginRight: 4 }}
                        />
                      ) : (
                        <Power size={13} color={isLabActive ? theme.colors.successDark : '#4B5563'} />
                      )}
                      <Text
                        style={[
                          styles.actionPillText,
                          isLabActive ? styles.statusActiveText : styles.statusInactiveText,
                        ]}
                      >
                        {isLabActive ? 'सक्रिय (Active)' : 'निष्क्रिय (Inactive)'}
                      </Text>
                    </TouchableOpacity>

                    {/* Rename Button */}
                    <TouchableOpacity
                      style={styles.renamePill}
                      onPress={() => handleOpenRename(lab)}
                      activeOpacity={0.7}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <Edit2 size={12} color={theme.colors.primaryDark} />
                      <Text style={styles.renamePillText}>नाम बदलें</Text>
                    </TouchableOpacity>

                    {/* View Statement Shortcut */}
                    <TouchableOpacity
                      style={styles.historyPill}
                      onPress={() =>
                        navigation.navigate('IndividualStatementModal', { labourerId: lab.id })
                      }
                      activeOpacity={0.7}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <Text style={styles.historyPillText}>हिसाब पर्ची 📄</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      </View>

      {/* ======================================================== */}
      {/* MODAL 1: ADD LABOURER (LH-LABOUR-LIFECYCLE-FIX-03) */}
      {/* ======================================================== */}
      <Modal visible={showAddModal} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>+ नया मजदूर पंजीकरण</Text>
              <TouchableOpacity onPress={() => !isSubmitting && setShowAddModal(false)}>
                <X size={20} color={theme.colors.textPrimary} />
              </TouchableOpacity>
            </View>

            <View style={styles.modalForm}>
              {/* Auto-generated Code & Contractor Association Badges */}
              <View style={styles.modalMetaRow}>
                <View style={styles.metaBadge}>
                  <Text style={styles.metaBadgeLabel}>मजदूर कोड (Auto):</Text>
                  <Text style={styles.metaBadgeVal}>{previewLabourerCode}</Text>
                </View>
                <View style={styles.metaBadge}>
                  <Text style={styles.metaBadgeLabel}>खाता / ठेकेदार:</Text>
                  <Text style={styles.metaBadgeVal} numberOfLines={1}>
                    {contractorName || 'मुख्य खाता'}
                  </Text>
                </View>
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>मजदूर का पूरा नाम *</Text>
                <TextInput
                  style={styles.formInput}
                  value={newName}
                  onChangeText={setNewName}
                  placeholder="उदा. रमेश कुमार"
                  editable={!isSubmitting}
                />
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>मोबाइल नंबर (10 अंक)</Text>
                <TextInput
                  style={styles.formInput}
                  keyboardType="phone-pad"
                  value={newPhone}
                  onChangeText={setNewPhone}
                  placeholder="उदा. 9829012345"
                  maxLength={10}
                  editable={!isSubmitting}
                />
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>कार्य प्रकार / भूमिका</Text>
                <TextInput
                  style={styles.formInput}
                  value={newRole}
                  onChangeText={setNewRole}
                  placeholder="उदा. लोडिंग वर्कर / मिस्त्री / सिलाई"
                  editable={!isSubmitting}
                />
              </View>

              {/* Initial Active Status Selector */}
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>प्रारंभिक स्थिति (Initial Status):</Text>
                <View style={styles.initialStatusRow}>
                  <TouchableOpacity
                    style={[
                      styles.statusSelectChip,
                      newIsActive && styles.statusSelectChipActive,
                    ]}
                    onPress={() => setNewIsActive(true)}
                  >
                    <Power size={13} color={newIsActive ? '#FFF' : '#137A38'} />
                    <Text
                      style={[
                        styles.statusSelectChipText,
                        newIsActive && styles.statusSelectChipTextActive,
                      ]}
                    >
                      सक्रिय (Active)
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.statusSelectChip,
                      !newIsActive && styles.statusSelectChipInactive,
                    ]}
                    onPress={() => setNewIsActive(false)}
                  >
                    <Power size={13} color={!newIsActive ? '#FFF' : '#4B5563'} />
                    <Text
                      style={[
                        styles.statusSelectChipText,
                        !newIsActive && styles.statusSelectChipTextActive,
                      ]}
                    >
                      निष्क्रिय (Inactive)
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* Effective Working Date */}
              <View style={styles.effectiveDateBox}>
                <Text style={styles.effectiveDateText}>
                  📅 प्रभावी कार्य तारीख: <Text style={{ fontWeight: '800' }}>{formatHindiDate(selectedDate)}</Text>
                </Text>
              </View>

              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>टिप्पणी / विवरण (वैकल्पिक)</Text>
                <TextInput
                  style={styles.formInput}
                  value={newNotes}
                  onChangeText={setNewNotes}
                  placeholder="उदा. निवासी, विशेष कौशल"
                  editable={!isSubmitting}
                />
              </View>
            </View>

            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setShowAddModal(false)}
                disabled={isSubmitting}
              >
                <Text style={styles.cancelBtnText}>रद्द करें</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.submitBtn, isSubmitting && { opacity: 0.7 }]}
                onPress={handleAddLabourerSubmit}
                disabled={isSubmitting}
              >
                {isSubmitting ? (
                  <ActivityIndicator size="small" color="#FFF" />
                ) : (
                  <Check size={18} color="#FFF" />
                )}
                <Text style={styles.submitBtnText}>
                  {isSubmitting ? 'पंजीकृत हो रहा है...' : 'मजदूर जोड़ें'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ======================================================== */}
      {/* MODAL 2: RENAME LABOURER (Strict: Preserves Stable ID & History) */}
      {/* ======================================================== */}
      <Modal visible={showRenameModal} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>मजदूर का नाम संशोधित करें</Text>
              <TouchableOpacity onPress={() => setShowRenameModal(false)}>
                <X size={20} color={theme.colors.textPrimary} />
              </TouchableOpacity>
            </View>

            <View style={styles.idPreserveNotice}>
              <ShieldAlert size={18} color={theme.colors.primaryDark} />
              <View style={{ flex: 1 }}>
                <Text style={styles.idPreserveTitle}>स्थिर लेबर कोड (Stable Local ID)</Text>
                <Text style={styles.idPreserveCode}>{targetLabourer?.id}</Text>
                <Text style={styles.idPreserveText}>
                  नाम बदलने पर भी पूर्व में दर्ज कार्य, भुगतान व हिसाब सुरक्षित रहेगा।
                </Text>
              </View>
            </View>

            <View style={styles.modalForm}>
              <View style={styles.formGroup}>
                <Text style={styles.formLabel}>नया नाम दर्ज करें</Text>
                <TextInput
                  style={styles.formInput}
                  value={renameValue}
                  onChangeText={setRenameValue}
                  placeholder="नया नाम दर्ज करें"
                />
              </View>
            </View>

            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setShowRenameModal(false)}
              >
                <Text style={styles.cancelBtnText}>रद्द करें</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.submitBtn}
                onPress={handleRenameSubmit}
              >
                <Check size={18} color="#FFF" />
                <Text style={styles.submitBtnText}>नाम सहेजें</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  content: {
    flex: 1,
    padding: theme.spacing.lg,
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 12,
    borderRadius: theme.borderRadius.md,
    borderWidth: 1,
    borderColor: theme.colors.surfaceBorder,
    marginBottom: theme.spacing.md,
    height: 46,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: theme.colors.textPrimary,
  },
  filterActionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: theme.spacing.md,
    gap: 8,
  },
  filterChipsRow: {
    flexDirection: 'row',
    gap: 6,
  },
  filterChip: {
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.colors.surfaceBorder,
  },
  filterChipActive: {
    backgroundColor: theme.colors.primaryLight,
    borderColor: theme.colors.primary,
  },
  filterChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.textSecondary,
  },
  filterChipTextActive: {
    color: theme.colors.primaryDark,
  },
  addLabourerBtn: {
    backgroundColor: theme.colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    gap: 4,
    elevation: 2,
  },
  addLabourerBtnText: {
    color: '#FFF',
    fontSize: 12,
    fontWeight: '800',
  },
  listScrollView: {
    flex: 1,
  },
  listContent: {
    paddingBottom: 40,
    gap: 10,
  },
  labourerCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.surfaceBorder,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
    elevation: 1,
  },
  inactiveCard: {
    opacity: 0.7,
    backgroundColor: '#F8FAFC',
  },
  cardMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatarCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: {
    color: '#FFF',
    fontSize: 15,
    fontWeight: '800',
  },
  labourerDetails: {
    flex: 1,
  },
  nameIdRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  labourerNameText: {
    fontSize: 15,
    fontWeight: '800',
    color: theme.colors.textPrimary,
  },
  idBadge: {
    backgroundColor: theme.colors.surfaceVariant,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  idBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: theme.colors.textSecondary,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  roleText: {
    fontSize: 12,
    color: theme.colors.textSecondary,
    fontWeight: '500',
  },
  phoneChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  phoneText: {
    fontSize: 11,
    color: theme.colors.textSecondary,
  },
  balanceSnapshotRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: theme.colors.surfaceBorder,
  },
  balanceSnapshotText: {
    fontSize: 11,
    color: theme.colors.textSecondary,
  },
  balanceText: {
    fontSize: 12,
    fontWeight: '800',
  },
  balanceDueText: {
    color: theme.colors.danger,
  },
  balanceClearText: {
    color: theme.colors.success,
  },
  cardActionsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: theme.colors.surfaceBorder,
  },
  actionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    gap: 4,
  },
  statusActivePill: {
    backgroundColor: theme.colors.successLight,
  },
  statusInactivePill: {
    backgroundColor: '#E5E7EB',
  },
  actionPillText: {
    fontSize: 10,
    fontWeight: '700',
  },
  statusActiveText: {
    color: theme.colors.successDark,
  },
  statusInactiveText: {
    color: '#4B5563',
  },
  renamePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.primaryLight,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    gap: 4,
  },
  renamePillText: {
    fontSize: 10,
    fontWeight: '700',
    color: theme.colors.primaryDark,
  },
  historyPill: {
    marginLeft: 'auto',
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  historyPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.textPrimary,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: theme.spacing.lg,
  },
  modalContent: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.borderRadius.xl,
    padding: theme.spacing.lg,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: theme.spacing.md,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: theme.colors.textPrimary,
  },
  modalForm: {
    gap: 12,
  },
  formGroup: {
    gap: 4,
  },
  formLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.textSecondary,
  },
  formInput: {
    backgroundColor: theme.colors.surfaceVariant,
    borderWidth: 1,
    borderColor: theme.colors.surfaceBorder,
    borderRadius: theme.borderRadius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: theme.colors.textPrimary,
  },
  modalButtons: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: theme.spacing.lg,
  },
  cancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: theme.colors.surfaceVariant,
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.textSecondary,
  },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    gap: 6,
  },
  submitBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#FFF',
  },
  actionPillBusy: {
    opacity: 0.6,
  },
  modalMetaRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 4,
  },
  metaBadge: {
    flex: 1,
    backgroundColor: theme.colors.surfaceVariant,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.colors.surfaceBorder,
  },
  metaBadgeLabel: {
    fontSize: 10,
    color: theme.colors.textMuted,
    fontWeight: '600',
  },
  metaBadgeVal: {
    fontSize: 12,
    color: theme.colors.textPrimary,
    fontWeight: '800',
    marginTop: 2,
  },
  initialStatusRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  statusSelectChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
  },
  statusSelectChipActive: {
    backgroundColor: '#137A38',
    borderColor: '#137A38',
  },
  statusSelectChipInactive: {
    backgroundColor: '#4B5563',
    borderColor: '#4B5563',
  },
  statusSelectChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  statusSelectChipTextActive: {
    color: '#FFFFFF',
  },
  effectiveDateBox: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  effectiveDateText: {
    fontSize: 12,
    color: '#92400E',
  },
  idPreserveNotice: {
    flexDirection: 'row',
    backgroundColor: theme.colors.primaryLight,
    padding: 10,
    borderRadius: 8,
    gap: 8,
    marginBottom: 12,
  },
  idPreserveTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.primaryDark,
  },
  idPreserveCode: {
    fontSize: 13,
    fontWeight: '800',
    color: theme.colors.textPrimary,
    fontFamily: 'monospace',
    marginTop: 1,
  },
  idPreserveText: {
    fontSize: 11,
    color: theme.colors.primaryDark,
    marginTop: 3,
  },
});

