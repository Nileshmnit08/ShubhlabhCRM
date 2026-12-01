// DailyPaymentScreen for LabourHisaab
// High-fidelity matching with user reference UI snapshot (Screen 2)
// Implements LH-LEDGER-01: Full daily payment and expense workflow, 3 segmented tabs:
// 1. [मजदूर भुगतान]: Fast checkbox-driven entry for daily labour payments & immediate service costs
// 2. [खर्च / सेवा]: Explicit service expense recording with strict allocation policy (Contractor vs Individual vs Group)
// 3. [सारांश]: Consolidated Daily Labour Ledger with per-labourer balances (supporting negative balances),
//    itemized work entries, payment logs, and service expense deductions

import React, { useState, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Alert,
} from 'react-native';
import {
  ArrowLeft,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Check,
  Utensils,
  Coffee,
  Bus,
  Plus,
  Save,
  Trash2,
  Edit2,
  FileSpreadsheet,
  Users,
} from 'lucide-react-native';
import theme from '../constants/theme';
import { useLabourHisaab } from '../context/LabourHisaabContext';
import { distributeDayWorkAllocation } from '../utils/calculations';
import { formatRupees } from '../utils/shareWhatsApp';
import { formatHindiDate } from '../utils/dates';

export default function DailyPaymentScreen({ route, navigation }) {
  const initialTab = route?.params?.initialTab || 'labour_payment';

  const {
    selectedDate,
    setSelectedDate,
    labourers,
    serviceExpenses,
    addBulkPayments,
    addServiceExpense,
    upsertDailyCategoryExpense,
    deletePayment,
    deleteServiceExpense,
    deleteWorkEntry,
    getDailyLedger,
    setDailyLabourSelection,
    isLabourerActiveOnDate,
    pendingDayStatusSyncCount,
    dayStatusSyncQueue,
    syncStatus,
    isOnline,
    checkConnectivity,
    syncNow,
    retryFailedSync,
  } = useLabourHisaab();

  const [activeTab, setActiveTab] = useState(initialTab); // 'labour_payment' | 'expenses' | 'summary'

  // Tab 1 state: 6 Labourers with amounts and checked states matching Screen 2
  const [labourerPayments, setLabourerPayments] = useState([
    { id: 'LH_LAB_001', name: 'गोलू', checked: true, amount: '1000' },
    { id: 'LH_LAB_002', name: 'सतीश', checked: true, amount: '1000' },
    { id: 'LH_LAB_003', name: 'आंग्रेश', checked: true, amount: '1000' },
    { id: 'LH_LAB_004', name: 'राहुल', checked: true, amount: '1000' },
    { id: 'LH_LAB_005', name: 'सोनू', checked: false, amount: '0' },
    { id: 'LH_LAB_006', name: 'आदित्य', checked: false, amount: '0' },
  ]);

  // Tab 1 quick expenses (LH-DAILY-EXPENSE-DEFAULT-ZERO-01: default ₹0 on any new date)
  const [foodExpense, setFoodExpense] = useState('0');
  const [teaExpense, setTeaExpense] = useState('0');
  const [transportExpense, setTransportExpense] = useState('0');

  // Tab 2 (Dedicated Expenses) state (default ₹0)
  const [expCategory, setExpCategory] = useState('tea_breakfast');
  const [expName, setExpName] = useState('चाय नाश्ता');
  const [expAmount, setExpAmount] = useState('0');
  const [expDescription, setExpDescription] = useState('');
  const [expAllocationType, setExpAllocationType] = useState('contractor_expense'); // 'contractor_expense' | 'individual' | 'group'
  const [expSelectedLabourers, setExpSelectedLabourers] = useState([]);

  // Sync quick-expense inputs from saved records for selectedDate (default ₹0 when none saved)
  useEffect(() => {
    const dayExps = (serviceExpenses || []).filter(
      e => String(e.date || '').slice(0, 10) === selectedDate
    );
    const sumCat = (cat) =>
      dayExps
        .filter(e => e.category === cat)
        .reduce((s, e) => s + (Number(e.amount) || 0), 0);

    const fAmt = sumCat('food_meals');
    const tAmt = sumCat('tea_breakfast');
    const trAmt = sumCat('transportation');

    setFoodExpense(fAmt > 0 ? String(fAmt) : '0');
    setTeaExpense(tAmt > 0 ? String(tAmt) : '0');
    setTransportExpense(trAmt > 0 ? String(trAmt) : '0');
  }, [selectedDate, serviceExpenses]);

  useEffect(() => {
    setExpAmount('0');
    setExpDescription('');
  }, [selectedDate]);

  // Date Navigation
  const handlePrevDay = () => {
    const d = new Date(selectedDate);
    d.setDate(d.getDate() - 1);
    setSelectedDate(d.toISOString().split('T')[0]);
  };

  const handleNextDay = () => {
    const d = new Date(selectedDate);
    d.setDate(d.getDate() + 1);
    setSelectedDate(d.toISOString().split('T')[0]);
  };

  // Toggle labourer checkbox for Tab 1
  const handleToggleLabourer = (index) => {
    setLabourerPayments(prev => {
      const copy = [...prev];
      const isChecked = !copy[index].checked;
      copy[index] = {
        ...copy[index],
        checked: isChecked,
        amount: isChecked ? (copy[index].amount === '0' ? '1000' : copy[index].amount) : '0',
      };
      return copy;
    });
  };

  const allChecked = labourerPayments.every(l => l.checked);
  const handleToggleSelectAll = () => {
    const nextState = !allChecked;
    setLabourerPayments(prev =>
      prev.map(l => ({
        ...l,
        checked: nextState,
        amount: nextState ? (l.amount === '0' ? '1000' : l.amount) : '0',
      }))
    );
  };

  const handleAmountChange = (index, val) => {
    setLabourerPayments(prev => {
      const copy = [...prev];
      copy[index] = { ...copy[index], amount: val };
      return copy;
    });
  };

  // Tab 1 Calculated Totals
  const totalPayment = labourerPayments.reduce(
    (acc, cur) => acc + (cur.checked ? (Number(cur.amount) || 0) : 0),
    0
  );

  const totalExpenses =
    (Number(foodExpense) || 0) +
    (Number(teaExpense) || 0) +
    (Number(transportExpense) || 0);

  const grandTotal = totalPayment + totalExpenses;

  // Tab 3: Dynamic Daily Ledger for Selected Date
  const dailyLedger = useMemo(() => {
    return getDailyLedger(selectedDate);
  }, [selectedDate, getDailyLedger]);

  // Tab 3 (सारांश): Date-wise Labour Selection & Equal Distribution State
  const [isSavingSelection, setIsSavingSelection] = useState(false);

  const eligibleSummaryLabourers = useMemo(() => {
    return (Array.isArray(labourers) ? labourers : []).filter(lab => {
      if (!lab) return false;
      const joinDate = lab.joinDate || lab.join_date || lab.joining_date;
      if (joinDate && selectedDate && joinDate > selectedDate) return false;
      return true;
    });
  }, [labourers, selectedDate]);

  const selectedSummaryIds = useMemo(() => {
    return eligibleSummaryLabourers
      .filter(lab => (typeof isLabourerActiveOnDate === 'function' ? isLabourerActiveOnDate(lab.id, selectedDate) : lab.isActive !== false))
      .map(lab => lab.id);
  }, [eligibleSummaryLabourers, selectedDate, isLabourerActiveOnDate]);

  const summaryDailyWagePool = Number(dailyLedger?.totalLabourEarned) || 0;

  const summaryAllocationsMap = useMemo(() => {
    const allocs = distributeDayWorkAllocation(
      summaryDailyWagePool,
      eligibleSummaryLabourers.map(l => l.id),
      selectedSummaryIds
    );
    return Object.fromEntries(allocs.map(a => [a.labourerId, a.allocatedAmount]));
  }, [summaryDailyWagePool, eligibleSummaryLabourers, selectedSummaryIds]);

  const summarySelectedCount = selectedSummaryIds.length;
  const summaryPerLabourerShare = summarySelectedCount > 0 && summaryDailyWagePool > 0
    ? Math.round((summaryDailyWagePool / summarySelectedCount) * 100) / 100
    : 0;
  const summaryDistributedAmount = useMemo(() => {
    const sum = selectedSummaryIds.reduce((acc, id) => acc + (Number(summaryAllocationsMap[id]) || 0), 0);
    return Math.round(sum * 100) / 100;
  }, [selectedSummaryIds, summaryAllocationsMap]);

  const allSummarySelected = eligibleSummaryLabourers.length > 0 && summarySelectedCount === eligibleSummaryLabourers.length;

  const handleToggleSummaryLabourer = async (labourerId) => {
    if (typeof setDailyLabourSelection !== 'function') return;
    const isCurrentlySelected = selectedSummaryIds.includes(labourerId);
    const nextIds = isCurrentlySelected
      ? selectedSummaryIds.filter(id => id !== labourerId)
      : [...selectedSummaryIds, labourerId];
    try {
      await setDailyLabourSelection(selectedDate, nextIds, {
        reason: isCurrentlySelected ? 'Unchecked in Summary tab' : 'Checked in Summary tab',
      });
    } catch (err) {
      Alert.alert('त्रुटि', err?.message || 'मजदूर चयन सेव करने में त्रुटि हुई।');
    }
  };

  const handleToggleSummarySelectAll = async () => {
    if (typeof setDailyLabourSelection !== 'function') return;
    const nextIds = allSummarySelected ? [] : eligibleSummaryLabourers.map(l => l.id);
    try {
      await setDailyLabourSelection(selectedDate, nextIds, {
        reason: allSummarySelected ? 'Deselect All in Summary tab' : 'Select All in Summary tab',
      });
    } catch (err) {
      Alert.alert('त्रुटि', err?.message || 'सभी मजदूर चयन अपडेट करने में त्रुटि हुई।');
    }
  };

  const handleSaveSummaryDistribution = async () => {
    if (summarySelectedCount === 0) {
      Alert.alert('सूचना', 'कृपया कम से कम एक मजदूर चुनें।');
      return;
    }
    setIsSavingSelection(true);
    try {
      const res = await setDailyLabourSelection(selectedDate, selectedSummaryIds, {
        reason: 'Final distribution confirmed in Summary tab',
      });
      if (typeof syncNow === 'function') {
        await syncNow().catch(() => {});
      }
      Alert.alert(
        'वितरण सेव हो गया ✅',
        `${formatRupees(summaryDistributedAmount)} को ${summarySelectedCount} मजदूरों में समान रूप से बाँट दिया गया।\n${res?.syncedToDb ? 'डेटाबेस में सुरक्षित (Saved to database)' : 'फ़ोन पर सुरक्षित (ऑनलाइन होने पर सिंक होगा)'}`
      );
    } catch (err) {
      Alert.alert('त्रुटि', err?.message || 'वितरण सेव करने में त्रुटि हुई।');
    } finally {
      setIsSavingSelection(false);
    }
  };

  // Save handler for Tab 1
  const handleSaveTab1 = () => {
    const paymentsToSave = labourerPayments
      .filter(l => l.checked && Number(l.amount) > 0)
      .map(l => ({
        labourerId: l.id,
        amount: Number(l.amount),
        paymentMethod: 'Cash',
        notes: 'दैनिक भुगतान',
      }));

    if (paymentsToSave.length > 0) {
      addBulkPayments({
        date: selectedDate,
        paymentItems: paymentsToSave,
      });
    }

    const activeIdsForFood = eligibleSummaryLabourers
      .filter(l => (typeof isLabourerActiveOnDate === 'function' ? isLabourerActiveOnDate(l.id, selectedDate) : l.isActive !== false))
      .map(l => l.id);

    upsertDailyCategoryExpense({
      date: selectedDate,
      category: 'food_meals',
      expenseName: 'खाना / भोजन',
      amount: Number(foodExpense) || 0,
      description: 'दैनिक भोजन',
      allocationType: activeIdsForFood.length > 0 ? 'group' : 'contractor_expense',
      allocatedLabourerIds: activeIdsForFood,
    });

    upsertDailyCategoryExpense({
      date: selectedDate,
      category: 'tea_breakfast',
      expenseName: 'चाय नाश्ता',
      amount: Number(teaExpense) || 0,
      description: 'शाम की चाय',
      allocationType: 'contractor_expense',
      allocatedLabourerIds: [],
    });

    upsertDailyCategoryExpense({
      date: selectedDate,
      category: 'transportation',
      expenseName: 'आवागमन / ट्रांसपोर्ट',
      amount: Number(transportExpense) || 0,
      description: 'आवागमन सेवा',
      allocationType: 'contractor_expense',
      allocatedLabourerIds: [],
    });

    Alert.alert(
      'सफलतापूर्वक सुरक्षित',
      `आज का कुल खर्च ₹ ${grandTotal.toLocaleString('en-IN')} (भुगतान: ₹ ${totalPayment.toLocaleString('en-IN')}, सेवा खर्च: ₹ ${totalExpenses.toLocaleString('en-IN')}) सफलतापूर्वक सहेज लिया गया।`,
      [{ text: 'ठीक है', onPress: () => navigation.goBack() }]
    );
  };

  // Save handler for Tab 2 (Dedicated Expense)
  const handleSaveDedicatedExpense = () => {
    const amt = Number(expAmount);
    if (!amt || amt <= 0) {
      Alert.alert('त्रुटि', 'कृपया वैध खर्च राशि दर्ज करें।');
      return;
    }
    if (expAllocationType !== 'contractor_expense' && expSelectedLabourers.length === 0) {
      Alert.alert('त्रुटि', 'कृपया कटौती के लिए कम से कम एक मजदूर का चयन करें।');
      return;
    }

    addServiceExpense({
      date: selectedDate,
      category: expCategory,
      expenseName: expName,
      amount: amt,
      description: expDescription,
      allocationType: expAllocationType,
      allocatedLabourerIds: expAllocationType === 'contractor_expense' ? [] : expSelectedLabourers,
    });

    setExpAmount('0');
    setExpDescription('');

    Alert.alert(
      'सेवा खर्च दर्ज',
      `${expName} (₹ ${amt.toLocaleString('en-IN')}) दर्ज कर दिया गया है।`,
      [{ text: 'ठीक है', onPress: () => setActiveTab('summary') }]
    );
  };

  const failedWorkEntries = Array.isArray(syncStatus?.failed) ? syncStatus.failed : [];
  const hasFailedSyncItems = (dayStatusSyncQueue || []).some(q => q.status === 'failed') || failedWorkEntries.length > 0;
  const totalPendingSyncCount = (dayStatusSyncQueue?.length || pendingDayStatusSyncCount || 0) + (syncStatus?.pending || 0);
  const [isManualSyncing, setIsManualSyncing] = useState(false);

  const handleManualSyncNow = async () => {
    if (isManualSyncing || syncStatus?.running) return;
    setIsManualSyncing(true);
    try {
      const online = typeof checkConnectivity === 'function' ? await checkConnectivity() : true;
      if (!online) {
        Alert.alert('इंटरनेट उपलब्ध नहीं', 'कृपया इंटरनेट कनेक्शन जांचें और दोबारा प्रयास करें।');
        return;
      }
      if (typeof syncNow === 'function') {
        await syncNow();
      }
    } catch (err) {
      Alert.alert('सिंक त्रुटि', err?.message || 'डेटाबेस से सिंक करने में त्रुटि हुई।');
    } finally {
      setIsManualSyncing(false);
    }
  };

  const handleRetryFailedSync = async () => {
    if (isManualSyncing || syncStatus?.running) return;
    setIsManualSyncing(true);
    try {
      const online = typeof checkConnectivity === 'function' ? await checkConnectivity() : true;
      if (!online) {
        Alert.alert('इंटरनेट उपलब्ध नहीं', 'कृपया इंटरनेट कनेक्शन जांचें और दोबारा प्रयास करें।');
        return;
      }
      if (typeof retryFailedSync === 'function') {
        await retryFailedSync();
      } else if (typeof syncNow === 'function') {
        await syncNow();
      }
    } catch (err) {
      Alert.alert('सिंक त्रुटि', err?.message || 'विफल रिकॉर्ड दोबारा भेजने में त्रुटि हुई।');
    } finally {
      setIsManualSyncing(false);
    }
  };

  return (
    <View style={styles.container}>
      {/* 1. TOP ORANGE HEADER */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => navigation.goBack()}
          activeOpacity={0.8}
        >
          <ArrowLeft size={22} color="#FFFFFF" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>दैनिक भुगतान</Text>
        <View style={{ width: 28 }} />
      </View>

      <ScrollView
        style={styles.scrollArea}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* 2. DATE STRIP */}
        <View style={styles.dateStrip}>
          <TouchableOpacity style={styles.chevronBtn} onPress={handlePrevDay}>
            <ChevronLeft size={20} color="#64748B" />
          </TouchableOpacity>
          <View style={styles.dateCenter}>
            <Calendar size={16} color="#EE5A00" />
            <Text style={styles.dateText}>
              {formatHindiDate(selectedDate)}
            </Text>
          </View>
          <TouchableOpacity style={styles.chevronBtn} onPress={handleNextDay}>
            <ChevronRight size={20} color="#64748B" />
          </TouchableOpacity>
        </View>

        {/* 3. SEGMENTED TABS */}
        <View style={styles.segmentedTabsRow}>
          <TouchableOpacity
            style={[styles.segTab, activeTab === 'labour_payment' && styles.segTabActive]}
            onPress={() => setActiveTab('labour_payment')}
            activeOpacity={0.8}
          >
            <Text
              style={[
                styles.segTabText,
                activeTab === 'labour_payment' && styles.segTabTextActive,
              ]}
            >
              मजदूर भुगतान
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.segTab, activeTab === 'expenses' && styles.segTabActive]}
            onPress={() => setActiveTab('expenses')}
            activeOpacity={0.8}
          >
            <Text
              style={[
                styles.segTabText,
                activeTab === 'expenses' && styles.segTabTextActive,
              ]}
            >
              खर्च / सेवा
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.segTab, activeTab === 'summary' && styles.segTabActive]}
            onPress={() => setActiveTab('summary')}
            activeOpacity={0.8}
          >
            <Text
              style={[
                styles.segTabText,
                activeTab === 'summary' && styles.segTabTextActive,
              ]}
            >
              सारांश
            </Text>
          </TouchableOpacity>
        </View>

        {/* ========================================================= */}
        {/* TAB 1: मजदूर भुगतान (Screen 2 Reference) */}
        {/* ========================================================= */}
        {activeTab === 'labour_payment' && (
          <View>
            {/* Section: आज के मजदूर (6) */}
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>आज के मजदूर ({labourerPayments.length})</Text>
              <TouchableOpacity
                style={styles.selectAllRow}
                onPress={handleToggleSelectAll}
                activeOpacity={0.7}
              >
                <View style={[styles.checkboxSquare, allChecked && styles.checkboxSquareChecked]}>
                  {allChecked && <Check size={14} color="#FFF" strokeWidth={3} />}
                </View>
                <Text style={styles.selectAllText}>सभी चुनें</Text>
              </TouchableOpacity>
            </View>

            {/* 6 Labourers List Container */}
            <View style={styles.labourersCard}>
              {labourerPayments.map((lab, idx) => (
                <View
                  key={lab.id}
                  style={[
                    styles.labourerRow,
                    idx === labourerPayments.length - 1 && { borderBottomWidth: 0 },
                  ]}
                >
                  <View style={styles.avatarWrap}>
                    <Text style={styles.avatarEmoji}>👨‍🌾</Text>
                  </View>

                  <Text style={styles.labourerName}>{lab.name}</Text>

                  <TouchableOpacity
                    style={[styles.checkboxSquare, lab.checked && styles.checkboxSquareChecked]}
                    onPress={() => handleToggleLabourer(idx)}
                    activeOpacity={0.7}
                  >
                    {lab.checked && <Check size={14} color="#FFF" strokeWidth={3} />}
                  </TouchableOpacity>

                  <View style={styles.amountInputWrap}>
                    <Text style={styles.rupeeSign}>₹</Text>
                    <TextInput
                      style={styles.amountInput}
                      value={lab.amount}
                      onChangeText={(val) => handleAmountChange(idx, val)}
                      keyboardType="numeric"
                      selectTextOnFocus
                    />
                  </View>
                </View>
              ))}
            </View>

            {/* Section: आज की अतिरिक्त सेवा / खर्च */}
            <View style={styles.expensesSection}>
              <Text style={styles.sectionTitle}>आज की अतिरिक्त सेवा / खर्च</Text>

              <View style={styles.expensesCard}>
                {/* Row 1: खाना (6 मजदूर) */}
                <View style={styles.expenseRow}>
                  <View style={styles.expenseLeft}>
                    <View style={[styles.expenseIconWrap, { backgroundColor: '#FFF2E6' }]}>
                      <Utensils size={16} color="#EE5A00" />
                    </View>
                    <Text style={styles.expenseLabel}>खाना / भोजन</Text>
                  </View>
                  <View style={styles.expenseInputWrap}>
                    <Text style={styles.rupeeSign}>₹</Text>
                    <TextInput
                      style={styles.expenseInput}
                      value={foodExpense}
                      onChangeText={setFoodExpense}
                      keyboardType="numeric"
                    />
                  </View>
                </View>

                {/* Row 2: चाय नाश्ता */}
                <View style={styles.expenseRow}>
                  <View style={styles.expenseLeft}>
                    <View style={[styles.expenseIconWrap, { backgroundColor: '#FEF3C7' }]}>
                      <Coffee size={16} color="#D97706" />
                    </View>
                    <Text style={styles.expenseLabel}>चाय नाश्ता</Text>
                  </View>
                  <View style={styles.expenseInputWrap}>
                    <Text style={styles.rupeeSign}>₹</Text>
                    <TextInput
                      style={styles.expenseInput}
                      value={teaExpense}
                      onChangeText={setTeaExpense}
                      keyboardType="numeric"
                    />
                  </View>
                </View>

                {/* Row 3: आवागमन / ट्रांसपोर्ट */}
                <View style={[styles.expenseRow, { borderBottomWidth: 0 }]}>
                  <View style={styles.expenseLeft}>
                    <View style={[styles.expenseIconWrap, { backgroundColor: '#FEE2E2' }]}>
                      <Bus size={16} color="#DC2626" />
                    </View>
                    <Text style={styles.expenseLabel}>आवागमन / ट्रांसपोर्ट</Text>
                  </View>
                  <View style={styles.expenseInputWrap}>
                    <Text style={styles.rupeeSign}>₹</Text>
                    <TextInput
                      style={styles.expenseInput}
                      value={transportExpense}
                      onChangeText={setTransportExpense}
                      keyboardType="numeric"
                    />
                  </View>
                </View>
              </View>

              {/* Add Other Expense Link */}
              <TouchableOpacity
                style={styles.addOtherExpenseBtn}
                onPress={() => setActiveTab('expenses')}
                activeOpacity={0.7}
              >
                <Plus size={16} color="#D92D20" />
                <Text style={styles.addOtherExpenseText}>अन्य खर्च जोड़ें</Text>
              </TouchableOpacity>
            </View>

            {/* Daily Summary Card */}
            <View style={styles.summaryCard}>
              <View style={styles.summaryLine}>
                <Text style={styles.summaryLabel}>आज कुल भुगतान</Text>
                <Text style={styles.summaryValue}>₹ {totalPayment.toLocaleString('en-IN')}</Text>
              </View>

              <View style={styles.summaryLine}>
                <Text style={styles.summaryLabel}>आज कुल खर्च (सेवा)</Text>
                <Text style={styles.summaryValue}>₹ {totalExpenses.toLocaleString('en-IN')}</Text>
              </View>

              <View style={styles.summaryTotalBar}>
                <Text style={styles.totalBarLabel}>आज का कुल खर्च</Text>
                <Text style={styles.totalBarValue}>₹ {grandTotal.toLocaleString('en-IN')}</Text>
              </View>
            </View>

            {/* Save Button (Bottom CTA) */}
            <TouchableOpacity
              style={styles.saveCtaBtn}
              onPress={handleSaveTab1}
              activeOpacity={0.85}
            >
              <Save size={20} color="#FFFFFF" />
              <Text style={styles.saveCtaText}>सेव करें</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* ========================================================= */}
        {/* TAB 2: खर्च / सेवा (Explicit Allocation Policy) */}
        {/* ========================================================= */}
        {activeTab === 'expenses' && (
          <View style={styles.dedicatedExpenseForm}>
            <Text style={styles.sectionTitle}>सेवा खर्च विवरण दर्ज करें</Text>

            {/* Category Selector */}
            <View style={styles.expenseCategoryChipsRow}>
              {[
                { id: 'tea_breakfast', label: '☕ चाय नाश्ता' },
                { id: 'food_meals', label: '🍲 खाना / भोजन' },
                { id: 'transportation', label: '🚌 आवागमन' },
                { id: 'accommodation', label: '🏠 कमरा / आवास' },
              ].map(cat => (
                <TouchableOpacity
                  key={cat.id}
                  style={[styles.expChip, expCategory === cat.id && styles.expChipActive]}
                  onPress={() => {
                    setExpCategory(cat.id);
                    setExpName(cat.label.replace(/^[^\s]+\s/, ''));
                  }}
                >
                  <Text style={[styles.expChipText, expCategory === cat.id && styles.expChipTextActive]}>
                    {cat.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Expense Name & Amount */}
            <View style={styles.formGroupCard}>
              <Text style={styles.fieldLabel}>खर्च का नाम</Text>
              <TextInput
                style={styles.formInput}
                value={expName}
                onChangeText={setExpName}
                placeholder="जैसे: सुबह का नाश्ता, डीजल..."
              />

              <Text style={[styles.fieldLabel, { marginTop: 10 }]}>राशि (₹)</Text>
              <TextInput
                style={[styles.formInput, { fontSize: 16, fontWeight: '800' }]}
                value={expAmount}
                onChangeText={setExpAmount}
                keyboardType="numeric"
              />
            </View>

            {/* Allocation Policy */}
            <Text style={[styles.sectionTitle, { marginTop: 14 }]}>खर्च आवंटन नीति (Allocation Scope)</Text>
            <View style={styles.allocationPolicyBox}>
              <TouchableOpacity
                style={[styles.policyOption, expAllocationType === 'contractor_expense' && styles.policyOptionActive]}
                onPress={() => setExpAllocationType('contractor_expense')}
              >
                <View style={styles.radioCircle}>
                  {expAllocationType === 'contractor_expense' && <View style={styles.radioInner} />}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.policyTitle}>👷‍♂️ ठेकेदार वहन खर्च</Text>
                  <Text style={styles.policySubtitle}>मजदूरों की कमाई से कोई कटौती नहीं होगी।</Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.policyOption, expAllocationType === 'group' && styles.policyOptionActive]}
                onPress={() => setExpAllocationType('group')}
              >
                <View style={styles.radioCircle}>
                  {expAllocationType === 'group' && <View style={styles.radioInner} />}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.policyTitle}>👥 ग्रुप कटौती (Group Deduction)</Text>
                  <Text style={styles.policySubtitle}>चयनित मजदूरों में बराबर बांटा जाएगा।</Text>
                </View>
              </TouchableOpacity>
            </View>

            {/* Select Labourers if Group Deduction */}
            {expAllocationType !== 'contractor_expense' && (
              <View style={styles.labourersSelectBox}>
                <Text style={styles.fieldLabel}>कटौती हेतु मजदूर चुनें:</Text>
                <View style={styles.labourerCheckRow}>
                  {(Array.isArray(labourers) ? labourers : []).filter(l => l && l.isActive).map(lab => {
                    const isSel = (expSelectedLabourers || []).includes(lab.id);
                    return (
                      <TouchableOpacity
                        key={lab.id}
                        style={[styles.labTag, isSel && styles.labTagActive]}
                        onPress={() => {
                          setExpSelectedLabourers(prev =>
                            prev.includes(lab.id) ? prev.filter(x => x !== lab.id) : [...prev, lab.id]
                          );
                        }}
                      >
                        <Text style={[styles.labTagText, isSel && styles.labTagTextActive]}>
                          {isSel ? '✓ ' : ''}{lab.name}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            )}

            <TouchableOpacity
              style={[styles.saveCtaBtn, { marginTop: 16 }]}
              onPress={handleSaveDedicatedExpense}
              activeOpacity={0.85}
            >
              <Save size={20} color="#FFFFFF" />
              <Text style={styles.saveCtaText}>सेवा खर्च सुरक्षित करें</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* ========================================================= */}
        {/* TAB 3: सारांश (CONSOLIDATED DAILY LABOUR LEDGER & SELECTION) */}
        {/* ========================================================= */}
        {activeTab === 'summary' && (
          <View style={styles.ledgerContainer}>
            {/* Main Summary & Selection Card matching UI Reference */}
            <View style={styles.selectionOuterCard}>
              <Text style={styles.selectionOuterTitle}>दैनिक सारांश – मजदूर चयन और वितरण</Text>

              {/* 4 Summary Cards */}
              <View style={styles.ledgerKpiRow}>
                <View style={styles.ledgerKpiBox}>
                  <Text style={styles.kpiLabelSmall}>कुल मजदूरी</Text>
                  <Text style={[styles.kpiValueSmall, { color: '#137A38' }]}>
                    {formatRupees(summaryDailyWagePool)}
                  </Text>
                </View>
                <View style={styles.ledgerKpiBox}>
                  <Text style={styles.kpiLabelSmall}>चयनित मजदूर</Text>
                  <Text style={[styles.kpiValueSmall, { color: '#2563EB' }]}>
                    {summarySelectedCount}
                  </Text>
                </View>
                <View style={styles.ledgerKpiBox}>
                  <Text style={styles.kpiLabelSmall}>प्रति मजदूर</Text>
                  <Text style={[styles.kpiValueSmall, { color: '#137A38' }]}>
                    {formatRupees(summaryPerLabourerShare)}
                  </Text>
                </View>
                <View style={styles.ledgerKpiBox}>
                  <Text style={styles.kpiLabelSmall}>वितरित राशि</Text>
                  <Text style={[styles.kpiValueSmall, { color: '#137A38' }]}>
                    {formatRupees(summaryDistributedAmount)}
                  </Text>
                </View>
              </View>

              {totalPendingSyncCount > 0 && (
                <View style={styles.syncStatusPanel}>
                  <View style={styles.syncPanelHeader}>
                    <Text style={styles.syncPanelTitle}>Sync Status</Text>
                    <View style={[styles.syncPendingBadge, (syncStatus?.running || isManualSyncing) && styles.syncRunningBadge]}>
                      <Text style={styles.syncPendingBadgeText}>
                        {(syncStatus?.running || isManualSyncing) ? 'Syncing...' : `${totalPendingSyncCount} Pending`}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.syncConnRow}>
                    <View style={[styles.syncConnDot, { backgroundColor: isOnline ? '#16A34A' : '#DC2626' }]} />
                    <Text style={[styles.syncConnText, { color: isOnline ? '#15803D' : '#B91C1C' }]}>
                      {isOnline ? 'Internet connected' : 'Offline — waiting for internet'}
                    </Text>
                  </View>

                  <Text style={styles.syncPanelSub}>
                    {totalPendingSyncCount} {totalPendingSyncCount === 1 ? 'record is' : 'records are'} waiting to sync with the database.
                  </Text>

                  <View style={styles.syncRecordsBox}>
                    <View style={styles.syncRecordsSummaryRow}>
                      <Text style={styles.syncRecordsLabel}>Pending records</Text>
                      <Text style={styles.syncRecordsCount}>{totalPendingSyncCount}</Text>
                    </View>

                    {(dayStatusSyncQueue || []).map((q) => (
                      <View key={q.id} style={styles.syncRecordItem}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.syncRecordTitle}>
                            {q.date} · {(q.selectedIds || []).length} मजदूर चयन
                          </Text>
                          {q.error ? (
                            <Text style={styles.syncRecordError} numberOfLines={2}>
                              ⚠️ {q.error}
                            </Text>
                          ) : null}
                        </View>
                        <View style={[
                          styles.syncItemPill,
                          q.status === 'syncing' && styles.syncItemPillSyncing,
                          q.status === 'failed' && styles.syncItemPillFailed,
                        ]}>
                          <Text style={[
                            styles.syncItemPillText,
                            q.status === 'syncing' && styles.syncItemPillTextSyncing,
                            q.status === 'failed' && styles.syncItemPillTextFailed,
                          ]}>
                            {q.status === 'syncing' ? 'Syncing' : q.status === 'failed' ? 'Failed' : 'Pending'}
                          </Text>
                        </View>
                      </View>
                    ))}

                    {failedWorkEntries.map((f) => (
                      <View key={`fail_${f.localId}`} style={styles.syncRecordItem}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.syncRecordTitle}>Work Entry: {f.localId}</Text>
                          {f.message ? (
                            <Text style={styles.syncRecordError} numberOfLines={2}>
                              ⚠️ {f.message}
                            </Text>
                          ) : null}
                        </View>
                        <View style={[styles.syncItemPill, styles.syncItemPillFailed]}>
                          <Text style={[styles.syncItemPillText, styles.syncItemPillTextFailed]}>Failed</Text>
                        </View>
                      </View>
                    ))}

                    {syncStatus?.lastError && failedWorkEntries.length === 0 ? (
                      <Text style={styles.syncRecordError}>⚠️ {syncStatus.lastError}</Text>
                    ) : null}
                  </View>

                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    {hasFailedSyncItems && (
                      <TouchableOpacity
                        onPress={handleRetryFailedSync}
                        disabled={isManualSyncing || syncStatus?.running}
                        activeOpacity={0.85}
                        style={[
                          styles.syncNowBtn,
                          { flex: 1, backgroundColor: '#B91C1C' },
                          (isManualSyncing || syncStatus?.running) && styles.syncNowBtnDisabled,
                        ]}
                      >
                        <Text style={styles.syncNowBtnText}>
                          {(isManualSyncing || syncStatus?.running) ? 'Retrying...' : 'Retry Failed'}
                        </Text>
                      </TouchableOpacity>
                    )}

                    <TouchableOpacity
                      onPress={handleManualSyncNow}
                      disabled={isManualSyncing || syncStatus?.running}
                      activeOpacity={0.85}
                      style={[
                        styles.syncNowBtn,
                        { flex: 1 },
                        (isManualSyncing || syncStatus?.running) && styles.syncNowBtnDisabled,
                      ]}
                    >
                      <Text style={styles.syncNowBtnText}>
                        {(isManualSyncing || syncStatus?.running) ? 'Syncing...' : 'Sync All'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              {/* Labour Selection Table Card */}
              <View style={styles.selectionInnerCard}>
                <View style={styles.selectionHeaderRow}>
                  <TouchableOpacity
                    onPress={handleToggleSummarySelectAll}
                    style={styles.selectionHeaderLeft}
                    activeOpacity={0.7}
                  >
                    <View style={[styles.selCheckbox, allSummarySelected && styles.selCheckboxChecked]}>
                      {allSummarySelected && <Check size={13} color="#FFFFFF" strokeWidth={3} />}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.selectionHeaderTitle}>
                        मजदूर चुनें <Text style={styles.selectionHeaderSub}>(राशि समान रूप से वितरित होगी)</Text>
                      </Text>
                    </View>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={handleToggleSummarySelectAll}
                    style={styles.selectAllBtn}
                    activeOpacity={0.7}
                  >
                    <View style={[styles.selCheckboxSmall, allSummarySelected && styles.selCheckboxChecked]}>
                      {allSummarySelected && <Check size={11} color="#FFFFFF" strokeWidth={3} />}
                    </View>
                    <Text style={styles.selectAllText}>
                      {allSummarySelected ? 'सभी हटाएं' : 'सभी चुनें'}
                    </Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.selectionColHead}>
                  <Text style={[styles.ledgerTh, { flex: 1, paddingLeft: 32 }]}>मजदूर का नाम</Text>
                  <Text style={[styles.ledgerTh, { textAlign: 'right' }]}>दैनिक राशि (₹)</Text>
                </View>

                {eligibleSummaryLabourers.length === 0 ? (
                  <View style={styles.emptySelectionBox}>
                    <Text style={styles.emptySelectionText}>इस तारीख के लिए कोई पात्र मजदूर नहीं है।</Text>
                  </View>
                ) : (
                  eligibleSummaryLabourers.map((lab) => {
                    const isSelected = selectedSummaryIds.includes(lab.id);
                    const allocAmt = Number(summaryAllocationsMap[lab.id]) || 0;
                    return (
                      <TouchableOpacity
                        key={lab.id}
                        onPress={() => handleToggleSummaryLabourer(lab.id)}
                        activeOpacity={0.75}
                        style={[
                          styles.selectionLabRow,
                          isSelected && styles.selectionLabRowSelected,
                        ]}
                      >
                        <View style={[styles.selCheckbox, isSelected && styles.selCheckboxChecked]}>
                          {isSelected && <Check size={13} color="#FFFFFF" strokeWidth={3} />}
                        </View>
                        <Text style={[styles.selectionLabName, isSelected && styles.selectionLabNameSelected]}>
                          {lab.name}
                        </Text>
                        <Text style={[styles.selectionLabAmt, isSelected && styles.selectionLabAmtSelected]}>
                          {isSelected ? formatRupees(allocAmt) : '–'}
                        </Text>
                      </TouchableOpacity>
                    );
                  })
                )}
              </View>
            </View>

            {/* Bottom Action CTA Button */}
            <TouchableOpacity
              onPress={handleSaveSummaryDistribution}
              disabled={summarySelectedCount === 0 || isSavingSelection}
              activeOpacity={0.85}
              style={[
                styles.saveCtaBtn,
                (summarySelectedCount === 0 || isSavingSelection) && styles.saveCtaBtnDisabled,
              ]}
            >
              <Save size={18} color="#FFFFFF" />
              <Text style={styles.saveCtaText}>
                {summarySelectedCount === 0
                  ? 'वितरण सेव करने के लिए कम से कम 1 मजदूर चुनें'
                  : `${formatRupees(summaryDailyWagePool)} को ${summarySelectedCount} मजदूरों में बाँटें और सेव करें`}
              </Text>
            </TouchableOpacity>

            {summarySelectedCount === 0 && (
              <Text style={styles.zeroSelectedHint}>
                ⚠️ कोई मजदूर चयनित नहीं है। कृपया ऊपर चेकबॉक्स से कम से कम एक मजदूर चुनें।
              </Text>
            )}

            {/* Individual Labourer Daily Balances Table */}
            <View style={styles.ledgerCard}>
              <View style={styles.ledgerHeader}>
                <Text style={styles.ledgerTitle}>मजदूर-वार दैनिक लेजर (Daily Balances)</Text>
              </View>

              <View style={styles.ledgerTableHead}>
                <Text style={[styles.ledgerTh, { flex: 1.2 }]}>मजदूर</Text>
                <Text style={[styles.ledgerTh, { width: 55, textAlign: 'right' }]}>कमाई</Text>
                <Text style={[styles.ledgerTh, { width: 55, textAlign: 'right' }]}>भुगतान</Text>
                <Text style={[styles.ledgerTh, { width: 55, textAlign: 'right' }]}>कटौती</Text>
                <Text style={[styles.ledgerTh, { width: 65, textAlign: 'right' }]}>बकाया</Text>
              </View>

              {(dailyLedger?.labourerLedger || []).map((lab) => {
                const isNeg = lab.remainingBalance < 0;
                return (
                  <View key={lab.labourerId} style={styles.ledgerTableRow}>
                    <Text style={[styles.ledgerTd, { flex: 1.2, fontWeight: '800' }]}>
                      {lab.labourerName}
                    </Text>
                    <Text style={[styles.ledgerTd, { width: 55, textAlign: 'right', color: '#137A38' }]}>
                      ₹ {lab.earned}
                    </Text>
                    <Text style={[styles.ledgerTd, { width: 55, textAlign: 'right', color: '#2563EB' }]}>
                      ₹ {lab.paid}
                    </Text>
                    <Text style={[styles.ledgerTd, { width: 55, textAlign: 'right', color: '#64748B' }]}>
                      ₹ {lab.deductions}
                    </Text>
                    <Text
                      style={[
                        styles.ledgerTd,
                        {
                          width: 65,
                          textAlign: 'right',
                          fontWeight: '900',
                          color: isNeg ? '#D92D20' : lab.remainingBalance === 0 ? '#1E293B' : '#137A38',
                        },
                      ]}
                    >
                      {isNeg ? `- ₹ ${Math.abs(lab.remainingBalance)}` : `₹ ${lab.remainingBalance}`}
                    </Text>
                  </View>
                );
              })}
            </View>

            {/* Today's Recorded Items (Work, Payments, Expenses) */}
            <View style={styles.detailsCard}>
              <Text style={styles.detailsTitle}>आज की प्रविष्टियां विवरण (Saved Records)</Text>

              {/* Work */}
              <Text style={styles.itemTypeHeader}>📦 उत्पादन कार्य ({(dailyLedger?.workEntries || []).length})</Text>
              {(dailyLedger?.workEntries || []).map((w) => (
                <View key={w.id} style={styles.detailRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.detailName}>{w.categoryName}</Text>
                    <Text style={styles.detailSub}>
                      {w.totalKg > 0 ? `${w.totalKg} kg (${w.totalBags} बोरी)` : `${w.totalBatches} बैच`}
                    </Text>
                  </View>
                  <Text style={[styles.detailAmt, { color: '#137A38' }]}>+ {formatRupees(w.totalAmount)}</Text>
                  <TouchableOpacity
                    onPress={() => navigation.navigate('AddWorkEntryModal', { workEntryToEdit: w })}
                    style={{ marginLeft: 8 }}
                    accessibilityLabel="सम्पादित करें"
                  >
                    <Edit2 size={16} color="#2563EB" />
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => {
                      // Removed from device storage first; the list refreshes only after that succeeds.
                      deleteWorkEntry(w.id).catch((e) => Alert.alert('त्रुटि', `प्रविष्टि हटाई नहीं जा सकी।${e?.message ? `\n(${e.message})` : ''}`));
                    }}
                    style={{ marginLeft: 8 }}
                    accessibilityLabel="हटाएं"
                  >
                    <Trash2 size={16} color="#D92D20" />
                  </TouchableOpacity>
                </View>
              ))}

              {/* Payments */}
              <Text style={[styles.itemTypeHeader, { marginTop: 12 }]}>💵 भुगतान प्रविष्टियां ({(dailyLedger?.payments || []).length})</Text>
              {(dailyLedger?.payments || []).map((p) => (
                <View key={p.id} style={styles.detailRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.detailName}>{p.labourerName}</Text>
                    <Text style={styles.detailSub}>{p.paymentMethod} • {p.notes || 'दैनिक भुगतान'}</Text>
                  </View>
                  <Text style={[styles.detailAmt, { color: '#2563EB' }]}>- {formatRupees(p.amount)}</Text>
                  <TouchableOpacity
                    onPress={() => deletePayment(p.id)}
                    style={{ marginLeft: 8 }}
                  >
                    <Trash2 size={16} color="#D92D20" />
                  </TouchableOpacity>
                </View>
              ))}

              {/* Expenses */}
              <Text style={[styles.itemTypeHeader, { marginTop: 12 }]}>☕ सेवा खर्च प्रविष्टियां ({(dailyLedger?.serviceExpenses || []).length})</Text>
              {(dailyLedger?.serviceExpenses || []).map((e) => (
                <View key={e.id} style={styles.detailRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.detailName}>{e.expenseName}</Text>
                    <Text style={styles.detailSub}>
                      {e.allocationType === 'contractor_expense' ? 'ठेकेदार वहन (मजदूर से नहीं कटेगा)' : 'ग्रुप कटौती'}
                    </Text>
                  </View>
                  <Text style={[styles.detailAmt, { color: '#D97706' }]}>₹ {e.amount}</Text>
                  <TouchableOpacity
                    onPress={() => deleteServiceExpense(e.id)}
                    style={{ marginLeft: 8 }}
                  >
                    <Trash2 size={16} color="#D92D20" />
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FAF9F6',
  },
  header: {
    backgroundColor: '#F57C00',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
  scrollArea: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 30,
  },
  dateStrip: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: '#EFECE6',
    marginBottom: 12,
  },
  chevronBtn: {
    padding: 4,
  },
  dateCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dateText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#1E293B',
  },
  segmentedTabsRow: {
    flexDirection: 'row',
    backgroundColor: '#F1EFEA',
    borderRadius: 12,
    padding: 3,
    marginBottom: 14,
    gap: 4,
  },
  segTab: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9,
  },
  segTabActive: {
    backgroundColor: '#137A38',
  },
  segTabText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748B',
  },
  segTabTextActive: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '900',
    color: '#1E293B',
  },
  selectAllRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  selectAllText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#137A38',
  },
  labourersCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#EFECE6',
    paddingHorizontal: 14,
    paddingVertical: 4,
    marginBottom: 14,
  },
  labourerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F5F3EF',
    gap: 10,
  },
  avatarWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarEmoji: {
    fontSize: 16,
  },
  labourerName: {
    fontSize: 14,
    fontWeight: '800',
    color: '#1E293B',
    flex: 1,
  },
  checkboxSquare: {
    width: 22,
    height: 22,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  checkboxSquareChecked: {
    backgroundColor: '#137A38',
    borderColor: '#137A38',
  },
  amountInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FAF9F6',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    width: 100,
  },
  rupeeSign: {
    fontSize: 13,
    fontWeight: '700',
    color: '#64748B',
    marginRight: 4,
  },
  amountInput: {
    fontSize: 14,
    fontWeight: '800',
    color: '#1E293B',
    padding: 0,
    flex: 1,
    textAlign: 'right',
  },
  expensesSection: {
    marginBottom: 14,
  },
  expensesCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#EFECE6',
    paddingHorizontal: 14,
    paddingVertical: 4,
    marginTop: 8,
    marginBottom: 8,
  },
  expenseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F5F3EF',
  },
  expenseLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  expenseIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  expenseLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1E293B',
  },
  expenseInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FAF9F6',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    width: 90,
  },
  expenseInput: {
    fontSize: 13,
    fontWeight: '800',
    color: '#1E293B',
    padding: 0,
    flex: 1,
    textAlign: 'right',
  },
  addOtherExpenseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 4,
  },
  addOtherExpenseText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#D92D20',
  },
  summaryCard: {
    backgroundColor: '#FFFBF5',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#F3EAD9',
    padding: 12,
    marginBottom: 16,
  },
  summaryLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
  },
  summaryLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748B',
  },
  summaryValue: {
    fontSize: 13,
    fontWeight: '800',
    color: '#1E293B',
  },
  summaryTotalBar: {
    backgroundColor: '#E8F5EC',
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 6,
  },
  totalBarLabel: {
    fontSize: 13,
    fontWeight: '900',
    color: '#137A38',
  },
  totalBarValue: {
    fontSize: 16,
    fontWeight: '900',
    color: '#137A38',
  },
  saveCtaBtn: {
    backgroundColor: '#137A38',
    borderRadius: 12,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    shadowColor: '#137A38',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 5,
    elevation: 3,
  },
  saveCtaText: {
    fontSize: 15,
    fontWeight: '900',
    color: '#FFFFFF',
  },

  // Tab 2 styles
  dedicatedExpenseForm: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#EFECE6',
  },
  expenseCategoryChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginVertical: 10,
  },
  expChip: {
    backgroundColor: '#FAF9F6',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  expChipActive: {
    backgroundColor: '#FFF2E6',
    borderColor: '#EE5A00',
  },
  expChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748B',
  },
  expChipTextActive: {
    color: '#EE5A00',
    fontWeight: '800',
  },
  formGroupCard: {
    marginVertical: 8,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748B',
    marginBottom: 4,
  },
  formInput: {
    backgroundColor: '#FAF9F6',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
    color: '#1E293B',
  },
  allocationPolicyBox: {
    gap: 8,
    marginTop: 8,
  },
  policyOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FAF9F6',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 10,
  },
  policyOptionActive: {
    backgroundColor: '#F0F9F3',
    borderColor: '#137A38',
  },
  radioCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#137A38',
  },
  policyTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#1E293B',
  },
  policySubtitle: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 1,
  },
  labourersSelectBox: {
    marginTop: 12,
  },
  labourerCheckRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 6,
  },
  labTag: {
    backgroundColor: '#F1F5F9',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  labTagActive: {
    backgroundColor: '#E8F5EC',
    borderColor: '#137A38',
  },
  labTagText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748B',
  },
  labTagTextActive: {
    color: '#137A38',
    fontWeight: '800',
  },

  // Tab 3 Ledger styles
  ledgerContainer: {
    gap: 12,
  },
  ledgerKpiRow: {
    flexDirection: 'row',
    gap: 6,
  },
  ledgerKpiBox: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    padding: 8,
    borderWidth: 1,
    borderColor: '#EFECE6',
    alignItems: 'center',
  },
  kpiLabelSmall: {
    fontSize: 9.5,
    color: '#64748B',
    fontWeight: '700',
  },
  kpiValueSmall: {
    fontSize: 13,
    fontWeight: '900',
    marginTop: 2,
  },
  ledgerCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#EFECE6',
    overflow: 'hidden',
  },
  ledgerHeader: {
    backgroundColor: '#FAF9F6',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#EFECE6',
  },
  ledgerTitle: {
    fontSize: 13,
    fontWeight: '900',
    color: '#1E293B',
  },
  ledgerTableHead: {
    flexDirection: 'row',
    paddingVertical: 8,
    paddingHorizontal: 10,
    backgroundColor: '#FAF9F6',
    borderBottomWidth: 1,
    borderBottomColor: '#F1EFEA',
  },
  ledgerTh: {
    fontSize: 10,
    fontWeight: '800',
    color: '#64748B',
  },
  ledgerTableRow: {
    flexDirection: 'row',
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F5F3EF',
    alignItems: 'center',
  },
  ledgerTd: {
    fontSize: 11.5,
    color: '#1E293B',
  },
  detailsCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#EFECE6',
  },
  detailsTitle: {
    fontSize: 13,
    fontWeight: '900',
    color: '#1E293B',
    marginBottom: 8,
  },
  itemTypeHeader: {
    fontSize: 12,
    fontWeight: '800',
    color: '#64748B',
    marginBottom: 6,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#F5F3EF',
  },
  detailName: {
    fontSize: 12,
    fontWeight: '800',
    color: '#1E293B',
  },
  detailSub: {
    fontSize: 10,
    color: '#64748B',
  },
  detailAmt: {
    fontSize: 12.5,
    fontWeight: '900',
  },
  // Summary Tab Labour Selection UI (LH-DAILY-LABOUR-SELECTION-PERSISTENCE-01)
  selectionOuterCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: '#EFECE6',
    gap: 10,
  },
  selectionOuterTitle: {
    fontSize: 14,
    fontWeight: '900',
    color: '#1E293B',
  },
  offlinePendingBanner: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  offlinePendingText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#B45309',
  },
  // Actionable Sync Status Panel (LH-OFFLINE-SYNC-RECOVERY-01)
  syncStatusPanel: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  syncPanelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  syncPanelTitle: {
    fontSize: 14,
    fontWeight: '900',
    color: '#1E293B',
  },
  syncPendingBadge: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#F59E0B',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
  },
  syncRunningBadge: {
    backgroundColor: '#DBEAFE',
    borderColor: '#3B82F6',
  },
  syncPendingBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#92400E',
  },
  syncConnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  syncConnDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  syncConnText: {
    fontSize: 12,
    fontWeight: '800',
  },
  syncPanelSub: {
    fontSize: 12,
    color: '#475569',
    fontWeight: '600',
  },
  syncRecordsBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#F1E8D0',
    padding: 10,
    gap: 6,
  },
  syncRecordsSummaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  syncRecordsLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748B',
  },
  syncRecordsCount: {
    fontSize: 15,
    fontWeight: '900',
    color: '#1E293B',
  },
  syncRecordItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    gap: 8,
  },
  syncRecordTitle: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#1E293B',
  },
  syncRecordError: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#DC2626',
    marginTop: 2,
  },
  syncItemPill: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  syncItemPillSyncing: {
    backgroundColor: '#DBEAFE',
  },
  syncItemPillFailed: {
    backgroundColor: '#FEE2E2',
  },
  syncItemPillText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#B45309',
  },
  syncItemPillTextSyncing: {
    color: '#1D4ED8',
  },
  syncItemPillTextFailed: {
    color: '#B91C1C',
  },
  syncNowBtn: {
    backgroundColor: '#EE5A00',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  syncNowBtnDisabled: {
    backgroundColor: '#FDBA74',
  },
  syncNowBtnText: {
    fontSize: 13,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  selectionInnerCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
  },
  selectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 10,
    backgroundColor: '#FAF9F6',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    gap: 8,
  },
  selectionHeaderLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  selectionHeaderTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#1E293B',
  },
  selectionHeaderSub: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  selectAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  selectAllText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#1E293B',
  },
  selectionColHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 7,
    paddingHorizontal: 10,
    backgroundColor: '#F8FAFC',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  selectionLabRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    backgroundColor: '#FFFFFF',
    gap: 10,
  },
  selectionLabRowSelected: {
    backgroundColor: '#E8F5EC',
  },
  selCheckbox: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  selCheckboxSmall: {
    width: 17,
    height: 17,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  selCheckboxChecked: {
    backgroundColor: '#137A38',
    borderColor: '#137A38',
  },
  selectionLabName: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: '#1E293B',
  },
  selectionLabNameSelected: {
    fontWeight: '900',
    color: '#0F172A',
  },
  selectionLabAmt: {
    fontSize: 13,
    fontWeight: '700',
    color: '#64748B',
  },
  selectionLabAmtSelected: {
    fontWeight: '900',
    color: '#137A38',
  },
  emptySelectionBox: {
    padding: 16,
    alignItems: 'center',
  },
  emptySelectionText: {
    fontSize: 12,
    color: '#64748B',
    fontWeight: '600',
  },
  saveCtaBtnDisabled: {
    backgroundColor: '#94A3B8',
    shadowOpacity: 0,
    elevation: 0,
  },
  zeroSelectedHint: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#D92D20',
    textAlign: 'center',
  },
});
