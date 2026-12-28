import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { colors, rounded } from '../theme/tokens';
import { useAuth } from '../context/AuthContext';
import { FarmerSurveyService } from '../services/FarmerSurveyService';
import {
  SURVEY_STATUS,
  MILK_CHANNELS,
  FARMER_PROBLEM_OPTIONS,
  INTEREST_LEVELS,
  USAGE_OPTIONS,
  FODDER_OPTIONS,
  validateDairyCounts,
  validateMilkProduction,
} from '../utils/farmerSurvey';

const STEP_TITLES = [
  '1. Farmer Information / किसान की जानकारी',
  '2. Dairy Farm Details / डेयरी फार्म विवरण',
  '3. Milk Production / दूध उत्पादन',
  '4. Feeding Practices / आहार व चारा',
  '5. Farmer Problems / मुख्य समस्याएं',
  '6. Sales Opportunity & Follow-up / बिक्री व फॉलो-अप',
];

export function FarmerFirstVisitSurveyScreen({ navigation, route }) {
  const { customer } = route.params || {};
  const partyId = customer?.id || route.params?.partyId;
  const { session, staffProfile } = useAuth();
  const userId = session?.user?.id;

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [step, setStep] = useState(1);
  const [showSummary, setShowSummary] = useState(false);
  const [products, setProducts] = useState([]);
  const [errorMsg, setErrorMsg] = useState(null);

  const [form, setForm] = useState({
    farmer_name: customer?.display_name || '',
    mobile: customer?.mobile || '',
    village: '',
    tehsil: '',
    district: '',
    farm_name: '',
    farm_latitude: customer?.latitude ?? null,
    farm_longitude: customer?.longitude ?? null,
    farm_location_accuracy: customer?.location_accuracy ?? null,
    total_adult_cows: '',
    total_adult_buffaloes: '',
    milking_cows: '',
    milking_buffaloes: '',
    dry_animals: '',
    pregnant_animals: '',
    calves_heifers: '',
    daily_cow_milk_litres: '',
    daily_buffalo_milk_litres: '',
    morning_milk_litres: '',
    evening_milk_litres: '',
    cow_milk_fat_pct: '',
    buffalo_milk_fat_pct: '',
    fat_measurement_date: '',
    fat_measurement_source: '',
    milk_selling_channel: '',
    current_feed_brand: '',
    daily_concentrate_kg: '',
    green_fodder_availability: '',
    dry_fodder_availability: '',
    mineral_mixture_usage: '',
    bypass_fat_usage: '',
    bypass_protein_usage: '',
    monthly_feed_expenditure: '',
    farmer_problems: [],
    problems_notes: '',
    products_discussed: [],
    product_interest: '',
    expected_monthly_qty: '',
    decision_maker: '',
    interest_level: '',
    next_follow_up_date: '',
    salesman_remarks: '',
  });

  useEffect(() => {
    let mounted = true;
    (async () => {
      const [existing, prodList] = await Promise.all([
        FarmerSurveyService.fetchFarmerProfile(partyId),
        FarmerSurveyService.fetchApprovedProducts(),
      ]);
      if (!mounted) return;
      setProducts(prodList);
      if (existing) {
        setForm((prev) => {
          const merged = { ...prev };
          for (const k of Object.keys(prev)) {
            if (existing[k] !== null && existing[k] !== undefined) {
              merged[k] = typeof prev[k] === 'string' && typeof existing[k] === 'number'
                ? String(existing[k])
                : existing[k];
            }
          }
          return merged;
        });
        if (existing.survey_status === SURVEY_STATUS.IN_PROGRESS && existing.current_step) {
          setStep(Math.min(6, Math.max(1, Number(existing.current_step) || 1)));
        }
      }
      setLoading(false);
    })();
    return () => { mounted = false; };
  }, [partyId]);

  const setField = (key, val) => {
    setErrorMsg(null);
    setForm((prev) => ({ ...prev, [key]: val }));
  };

  const toggleArrayItem = (key, item) => {
    setForm((prev) => {
      const arr = Array.isArray(prev[key]) ? prev[key] : [];
      return {
        ...prev,
        [key]: arr.includes(item) ? arr.filter((x) => x !== item) : [...arr, item],
      };
    });
  };

  const captureFarmGps = async () => {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission Needed', 'Location permission is required to capture farm GPS.');
        return;
      }
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setForm((prev) => ({
        ...prev,
        farm_latitude: loc.coords.latitude,
        farm_longitude: loc.coords.longitude,
        farm_location_accuracy: loc.coords.accuracy,
      }));
      Alert.alert('GPS Captured', 'Farm GPS location updated.');
    } catch (e) {
      Alert.alert('GPS Error', e?.message || 'Unable to capture GPS location.');
    }
  };

  const validateCurrentStep = () => {
    if (step === 2) {
      const res = validateDairyCounts(form);
      if (!res.isValid) {
        setErrorMsg(res.errors[0]);
        return false;
      }
    }
    if (step === 3) {
      const res = validateMilkProduction(form);
      if (!res.isValid) {
        setErrorMsg(res.errors[0]);
        return false;
      }
    }
    return true;
  };

  const handleSaveDraft = async () => {
    setSaving(true);
    try {
      await FarmerSurveyService.saveSurvey({
        partyId,
        formData: form,
        staffId: staffProfile?.id || userId,
        status: SURVEY_STATUS.IN_PROGRESS,
        currentStep: step,
        userId,
      });
      Alert.alert('Draft Saved / ड्राफ्ट सहेजा गया', 'Survey progress saved safely.');
    } catch (e) {
      Alert.alert('Error', e?.message || 'Failed to save draft.');
    } finally {
      setSaving(false);
    }
  };

  const handleNext = () => {
    if (!validateCurrentStep()) return;
    if (step < 6) {
      setStep((s) => s + 1);
    } else {
      setShowSummary(true);
    }
  };

  const handleSubmitFinal = async () => {
    const dairyCheck = validateDairyCounts(form);
    if (!dairyCheck.isValid) {
      Alert.alert('Invalid Farm Counts', dairyCheck.errors[0]);
      setShowSummary(false);
      setStep(2);
      return;
    }
    const milkCheck = validateMilkProduction(form);
    if (!milkCheck.isValid) {
      Alert.alert('Invalid Milk Data', milkCheck.errors[0]);
      setShowSummary(false);
      setStep(3);
      return;
    }

    setSaving(true);
    try {
      await FarmerSurveyService.saveSurvey({
        partyId,
        formData: form,
        staffId: staffProfile?.id || userId,
        status: SURVEY_STATUS.COMPLETED,
        currentStep: 6,
        userId,
      });
      Alert.alert('Survey Completed / सर्वे पूर्ण', 'Farmer profile has been saved and queued for CRM sync.');
      navigation.goBack();
    } catch (e) {
      Alert.alert('Save Error', e?.message || 'Failed to submit survey.');
    } finally {
      setSaving(false);
    }
  };

  const renderChipGroup = (label, key, options, multi = false) => (
    <View style={styles.fieldGroup}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.chipWrap}>
        {options.map((opt) => {
          const active = multi
            ? (form[key] || []).includes(opt)
            : form[key] === opt;
          return (
            <TouchableOpacity
              key={opt}
              style={[styles.chip, active && styles.chipActive]}
              onPress={() => (multi ? toggleArrayItem(key, opt) : setField(key, active ? '' : opt))}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{opt}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );

  const renderInput = (label, key, placeholder = '', keyboardType = 'default', multiline = false) => (
    <View style={styles.fieldGroup}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={[styles.input, multiline && { minHeight: 80, textAlignVertical: 'top' }]}
        value={String(form[key] ?? '')}
        onChangeText={(v) => setField(key, v)}
        placeholder={placeholder}
        keyboardType={keyboardType}
        multiline={multiline}
      />
    </View>
  );

  if (loading) {
    return (
      <SafeAreaView style={styles.centered}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={{ marginTop: 12, color: colors.onSurfaceVariant }}>Loading Farmer Survey...</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => (showSummary ? setShowSummary(false) : navigation.goBack())} style={styles.backBtn}>
          <MaterialIcons name="arrow-back" size={24} color={colors.onSurface} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>First Visit Farmer Survey</Text>
          <Text style={styles.headerSub}>किसान की जानकारी भरें • {showSummary ? 'Review & Submit' : `Step ${step} of 6`}</Text>
        </View>
        <TouchableOpacity onPress={handleSaveDraft} disabled={saving} style={styles.draftBtn}>
          <Text style={styles.draftBtnText}>Save Draft</Text>
        </TouchableOpacity>
      </View>

      {/* Progress Bar */}
      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, { width: `${showSummary ? 100 : (step / 6) * 100}%` }]} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        {errorMsg && (
          <View style={styles.errorBox}>
            <MaterialIcons name="error-outline" size={18} color="#B91C1C" />
            <Text style={styles.errorText}>{errorMsg}</Text>
          </View>
        )}

        {showSummary ? (
          <View style={styles.card}>
            <Text style={styles.stepHeading}>Survey Summary / सर्वे सारांश</Text>
            <Text style={styles.summaryRow}>Farmer / किसान: {form.farmer_name || '—'} ({form.mobile || '—'})</Text>
            <Text style={styles.summaryRow}>Village / गांव: {form.village || '—'}, {form.district || '—'}</Text>
            <Text style={styles.summaryRow}>Cows / गाय: {form.total_adult_cows || 0} (Milking: {form.milking_cows || 0})</Text>
            <Text style={styles.summaryRow}>Buffaloes / भैंस: {form.total_adult_buffaloes || 0} (Milking: {form.milking_buffaloes || 0})</Text>
            <Text style={styles.summaryRow}>Daily Milk / दैनिक दूध: Cow {form.daily_cow_milk_litres || 0}L, Buffalo {form.daily_buffalo_milk_litres || 0}L</Text>
            <Text style={styles.summaryRow}>Channel: {form.milk_selling_channel || 'Not Available'}</Text>
            <Text style={styles.summaryRow}>Problems: {(form.farmer_problems || []).join(', ') || 'None'}</Text>
            <Text style={styles.summaryRow}>Interest Level: {form.interest_level || '—'}</Text>
          </View>
        ) : (
          <View style={styles.card}>
            <Text style={styles.stepHeading}>{STEP_TITLES[step - 1]}</Text>

            {step === 1 && (
              <>
                {renderInput('Farmer Name / किसान का नाम', 'farmer_name', 'Enter farmer name')}
                {renderInput('Mobile Number / मोबाइल नंबर', 'mobile', '10-digit mobile', 'phone-pad')}
                {renderInput('Village / गांव', 'village', 'Village name')}
                {renderInput('Tehsil / तहसील', 'tehsil', 'Tehsil')}
                {renderInput('District / जिला', 'district', 'District')}
                {renderInput('Farm Name (Optional) / डेयरी नाम', 'farm_name', 'e.g. Balaji Dairy Farm')}
                <TouchableOpacity style={styles.gpsBtn} onPress={captureFarmGps}>
                  <MaterialIcons name="my-location" size={18} color="#15803D" />
                  <Text style={styles.gpsBtnText}>
                    {form.farm_latitude ? `GPS Captured (${Number(form.farm_latitude).toFixed(4)}, ${Number(form.farm_longitude).toFixed(4)})` : 'Capture Farm GPS / लोकेशन लें'}
                  </Text>
                </TouchableOpacity>
              </>
            )}

            {step === 2 && (
              <>
                {renderInput('Total Adult Cows / कुल वयस्क गाय', 'total_adult_cows', '0', 'numeric')}
                {renderInput('Total Adult Buffaloes / कुल वयस्क भैंस', 'total_adult_buffaloes', '0', 'numeric')}
                {renderInput('Milking Cows / दुधारू गाय', 'milking_cows', '0', 'numeric')}
                {renderInput('Milking Buffaloes / दुधारू भैंस', 'milking_buffaloes', '0', 'numeric')}
                {renderInput('Dry Cows & Buffaloes / सूखे पशु', 'dry_animals', '0', 'numeric')}
                {renderInput('Pregnant Animals / गाभिन पशु', 'pregnant_animals', '0', 'numeric')}
                {renderInput('Calves & Heifers / बछड़े व पड़िया', 'calves_heifers', '0', 'numeric')}
              </>
            )}

            {step === 3 && (
              <>
                {renderInput('Daily Cow Milk (Litres) / दैनिक गाय दूध', 'daily_cow_milk_litres', 'Litres or leave blank', 'decimal-pad')}
                {renderInput('Daily Buffalo Milk (Litres) / दैनिक भैंस दूध', 'daily_buffalo_milk_litres', 'Litres or leave blank', 'decimal-pad')}
                {renderInput('Morning Production (Optional)', 'morning_milk_litres', 'Litres', 'decimal-pad')}
                {renderInput('Evening Production (Optional)', 'evening_milk_litres', 'Litres', 'decimal-pad')}
                {renderInput('Avg Cow Milk Fat % (Optional)', 'cow_milk_fat_pct', 'e.g. 4.2', 'decimal-pad')}
                {renderInput('Avg Buffalo Milk Fat % (Optional)', 'buffalo_milk_fat_pct', 'e.g. 6.8', 'decimal-pad')}
                {renderInput('Fat Measurement Date & Source', 'fat_measurement_source', 'e.g. Dairy slip / Don\'t Know')}
                {renderChipGroup('Milk Selling Channel / दूध बिक्री केंद्र', 'milk_selling_channel', MILK_CHANNELS)}
              </>
            )}

            {step === 4 && (
              <>
                {renderInput('Current Cattle Feed Brand / वर्तमान पशु आहार ब्रांड', 'current_feed_brand', 'Brand name or Homemade')}
                {renderInput('Daily Concentrate Feed (kg) / दैनिक दाना मात्रा (किग्रा)', 'daily_concentrate_kg', 'kg', 'decimal-pad')}
                {renderChipGroup('Green Fodder Availability / हरा चारा', 'green_fodder_availability', FODDER_OPTIONS)}
                {renderChipGroup('Dry Fodder Availability / सूखा चारा', 'dry_fodder_availability', FODDER_OPTIONS)}
                {renderChipGroup('Mineral Mixture Usage / मिनरल मिक्सचर', 'mineral_mixture_usage', USAGE_OPTIONS)}
                {renderChipGroup('Bypass Fat Usage / बायपास फैट', 'bypass_fat_usage', USAGE_OPTIONS)}
                {renderChipGroup('Bypass Protein Usage / बायपास प्रोटीन', 'bypass_protein_usage', USAGE_OPTIONS)}
                {renderInput('Approx Monthly Feed Spend (₹) / मासिक आहार खर्च', 'monthly_feed_expenditure', '₹', 'numeric')}
              </>
            )}

            {step === 5 && (
              <>
                {renderChipGroup('Select Farmer Problems / मुख्य समस्याएं चुनें', 'farmer_problems', FARMER_PROBLEM_OPTIONS, true)}
                {renderInput('Additional Notes / अतिरिक्त टिप्पणी', 'problems_notes', 'Describe observations...', 'default', true)}
              </>
            )}

            {step === 6 && (
              <>
                {products.length > 0 && renderChipGroup('Products Discussed / उत्पाद चर्चा', 'products_discussed', products.map((p) => p.name), true)}
                {renderInput('Farmer Product Interest / किसान की रुचि', 'product_interest', 'Preferred feed or supplement')}
                {renderInput('Expected Monthly Requirement (Bags/Kg)', 'expected_monthly_qty', '0', 'numeric')}
                {renderInput('Purchase Decision-Maker / खरीदारी निर्णयकर्ता', 'decision_maker', 'e.g. Self / Father / Dairy Manager')}
                {renderChipGroup('Interest Level / रुचि स्तर', 'interest_level', INTEREST_LEVELS)}
                {renderInput('Next Follow-up Date (YYYY-MM-DD)', 'next_follow_up_date', '2026-12-30')}
                {renderInput('Salesman Remarks / सेल्समेन टिप्पणी', 'salesman_remarks', 'Final notes...', 'default', true)}
              </>
            )}
          </View>
        )}
      </ScrollView>

      {/* Bottom Action Bar */}
      <View style={styles.footer}>
        <TouchableOpacity
          style={styles.backActionBtn}
          onPress={() => {
            if (showSummary) setShowSummary(false);
            else if (step > 1) setStep((s) => s - 1);
            else navigation.goBack();
          }}
        >
          <Text style={styles.backActionText}>{step === 1 && !showSummary ? 'Complete Later' : 'Back'}</Text>
        </TouchableOpacity>

        {showSummary ? (
          <TouchableOpacity style={styles.primaryBtn} onPress={handleSubmitFinal} disabled={saving}>
            <Text style={styles.primaryBtnText}>{saving ? 'Saving...' : 'Submit Survey'}</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity style={styles.primaryBtn} onPress={handleNext}>
            <Text style={styles.primaryBtnText}>{step === 6 ? 'Review Summary' : 'Continue'}</Text>
          </TouchableOpacity>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F8FAFC' },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#F8FAFC' },
  header: { flexDirection: 'row', alignItems: 'center', padding: 14, backgroundColor: '#FFF', borderBottomWidth: 1, borderBottomColor: '#E2E8F0' },
  backBtn: { padding: 4, marginRight: 10 },
  headerTitle: { fontSize: 17, fontWeight: '700', color: '#0F172A' },
  headerSub: { fontSize: 12, color: '#64748B', marginTop: 2 },
  draftBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: '#EFF6FF', borderWidth: 1, borderColor: '#BFDBFE' },
  draftBtnText: { fontSize: 12, fontWeight: '700', color: '#1D4ED8' },
  progressTrack: { height: 4, backgroundColor: '#E2E8F0', width: '100%' },
  progressFill: { height: 4, backgroundColor: '#16A34A' },
  scroll: { padding: 16, paddingBottom: 90 },
  card: { backgroundColor: '#FFF', borderRadius: 12, padding: 16, borderWidth: 1, borderColor: '#E2E8F0' },
  stepHeading: { fontSize: 16, fontWeight: '700', color: '#0F172A', marginBottom: 14 },
  fieldGroup: { marginBottom: 14 },
  label: { fontSize: 13, fontWeight: '600', color: '#334155', marginBottom: 6 },
  input: { borderWidth: 1, borderColor: '#CBD5E1', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, backgroundColor: '#FFF', color: '#0F172A' },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20, borderWidth: 1, borderColor: '#CBD5E1', backgroundColor: '#F8FAFC' },
  chipActive: { backgroundColor: '#16A34A', borderColor: '#16A34A' },
  chipText: { fontSize: 13, color: '#334155', fontWeight: '600' },
  chipTextActive: { color: '#FFF' },
  gpsBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 8, backgroundColor: '#DCFCE7', borderWidth: 1, borderColor: '#BBF7D0', marginTop: 4 },
  gpsBtnText: { fontSize: 13, fontWeight: '700', color: '#15803D' },
  errorBox: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 8, backgroundColor: '#FEF2F2', borderWidth: 1, borderColor: '#FECACA', marginBottom: 12 },
  errorText: { fontSize: 13, color: '#B91C1C', flex: 1 },
  summaryRow: { fontSize: 14, color: '#1E293B', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: '#F1F5F9' },
  footer: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 14, backgroundColor: '#FFF', borderTopWidth: 1, borderTopColor: '#E2E8F0', gap: 12 },
  backActionBtn: { flex: 1, paddingVertical: 12, borderRadius: 10, borderWidth: 1, borderColor: '#CBD5E1', alignItems: 'center' },
  backActionText: { fontSize: 15, fontWeight: '600', color: '#334155' },
  primaryBtn: { flex: 1.5, paddingVertical: 12, borderRadius: 10, backgroundColor: '#16A34A', alignItems: 'center' },
  primaryBtnText: { fontSize: 15, fontWeight: '700', color: '#FFF' },
});
