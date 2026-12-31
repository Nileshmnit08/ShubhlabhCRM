import React, { useState, useEffect, useMemo } from 'react';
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
  MEASUREMENT_SOURCES,
  DECISION_MAKERS,
  validateDairyCounts,
  validateMilkProduction,
  toggleFarmerProblemSelection,
  resolveQuickFollowUpDate,
} from '../utils/farmerSurvey';

const STEP_TITLES = [
  '1. Farmer Information / किसान की जानकारी',
  '2. Dairy Farm Details / डेयरी फार्म विवरण',
  '3. Milk Production / दूध उत्पादन',
  '4. Feeding Practices / आहार व चारा',
  '5. Farmer Problems / मुख्य समस्याएं',
  '6. Sales Opportunity & Follow-up / बिक्री व फॉलो-अप',
];

const PROBLEM_LABELS = {
  'Low milk production': 'Low milk production / कम दूध उत्पादन',
  'Low milk fat': 'Low milk fat / कम फैट',
  'Low SNF': 'Low SNF / कम एसएनएफ',
  'High feed cost': 'High feed cost / महंगा चारा खर्च',
  'Low feed intake': 'Low feed intake / पशु कम खाता है',
  'Animal body condition concerns': 'Body condition concern / कमजोर शरीर',
  'Transition period feeding concerns': 'Transition feeding / ब्यांत से पहले-बाद आहार',
  'Mineral nutrition concerns': 'Mineral concern / खनिज की कमी',
  'No major problem': 'No major problem / कोई बड़ी समस्या नहीं',
  Other: 'Other / अन्य',
};

function CounterCard({ label, value, onChange }) {
  const num = value === '' || value === null || value === undefined ? 0 : Math.max(0, parseInt(value, 10) || 0);
  return (
    <View style={styles.counterCard}>
      <Text style={styles.counterLabel}>{label}</Text>
      <View style={styles.counterRow}>
        <TouchableOpacity
          style={styles.counterBtn}
          onPress={() => onChange(String(Math.max(0, num - 1)))}
          accessibilityRole="button"
          accessibilityLabel={`Decrease ${label}`}
        >
          <MaterialIcons name="remove" size={22} color="#0f172a" />
        </TouchableOpacity>
        <TextInput
          style={styles.counterInput}
          keyboardType="number-pad"
          value={value === '' || value === null || value === undefined ? '0' : String(value)}
          onChangeText={(t) => {
            const clean = t.replace(/[^0-9]/g, '');
            onChange(clean);
          }}
        />
        <TouchableOpacity
          style={[styles.counterBtn, styles.counterBtnPlus]}
          onPress={() => onChange(String(num + 1))}
          accessibilityRole="button"
          accessibilityLabel={`Increase ${label}`}
        >
          <MaterialIcons name="add" size={22} color="#fff" />
        </TouchableOpacity>
      </View>
    </View>
  );
}

function TapOptionGrid({ label, options, selectedValue, onSelect, multi = false }) {
  return (
    <View style={styles.fieldGroup}>
      {label ? <Text style={styles.fieldLabel}>{label}</Text> : null}
      <View style={styles.chipWrap}>
        {options.map((opt) => {
          const val = typeof opt === 'string' ? opt : opt.value;
          const text = typeof opt === 'string' ? opt : opt.label;
          const active = multi
            ? Array.isArray(selectedValue) && selectedValue.includes(val)
            : selectedValue === val;
          return (
            <TouchableOpacity
              key={val}
              style={[styles.tapCard, active && styles.tapCardActive]}
              onPress={() => onSelect(val)}
              accessibilityRole="button"
            >
              <MaterialIcons
                name={active ? 'check-circle' : 'radio-button-unchecked'}
                size={18}
                color={active ? '#fff' : '#64748b'}
              />
              <Text style={[styles.tapCardText, active && styles.tapCardTextActive]}>{text}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

function DecimalFieldCard({ label, unit, value, onChange }) {
  const isNA = value === '' || value === null || value === undefined;
  return (
    <View style={styles.decimalCard}>
      <View style={styles.decimalHeader}>
        <Text style={styles.fieldLabel}>{label}</Text>
        <TouchableOpacity
          style={[styles.naBtn, isNA && styles.naBtnActive]}
          onPress={() => onChange('')}
        >
          <Text style={[styles.naBtnText, isNA && styles.naBtnTextActive]}>Not Available</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.decimalInputRow}>
        <TextInput
          style={styles.decimalInput}
          keyboardType="decimal-pad"
          placeholder="Tap to enter..."
          value={value === null || value === undefined ? '' : String(value)}
          onChangeText={(t) => onChange(t.replace(/[^0-9.]/g, ''))}
        />
        <Text style={styles.unitBadge}>{unit}</Text>
      </View>
    </View>
  );
}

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

  // Address confirmation & search helpers
  const [detectedAddress, setDetectedAddress] = useState(null);
  const [addressConfirmed, setAddressConfirmed] = useState(false);
  const [brandSearch, setBrandSearch] = useState('');
  const [prodSearch, setProdSearch] = useState('');
  const [showRemarks, setShowRemarks] = useState(false);
  const [reqUnit, setReqUnit] = useState('kg');
  const [bagSizeKg, setBagSizeKg] = useState('50');
  const [rawReqInput, setRawReqInput] = useState('');

  const [form, setForm] = useState({
    farmer_name: customer?.display_name || '',
    mobile: customer?.mobile || '',
    village: customer?.city || '',
    tehsil: '',
    district: customer?.state || '',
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
              merged[k] =
                typeof prev[k] === 'string' && typeof existing[k] === 'number'
                  ? String(existing[k])
                  : existing[k];
            }
          }
          return merged;
        });
        if (existing.expected_monthly_qty) {
          setRawReqInput(String(existing.expected_monthly_qty));
        }
        if (existing.survey_status === SURVEY_STATUS.IN_PROGRESS && existing.current_step) {
          setStep(Math.min(6, Math.max(1, Number(existing.current_step) || 1)));
        }
      }
      setLoading(false);
    })();
    return () => {
      mounted = false;
    };
  }, [partyId]);

  const setField = (key, val) => {
    setErrorMsg(null);
    setForm((prev) => ({ ...prev, [key]: val }));
  };

  const toggleProduct = (name) => {
    setForm((prev) => {
      const arr = Array.isArray(prev.products_discussed) ? prev.products_discussed : [];
      return {
        ...prev,
        products_discussed: arr.includes(name) ? arr.filter((x) => x !== name) : [...arr, name],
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
      try {
        const geo = await Location.reverseGeocodeAsync({
          latitude: loc.coords.latitude,
          longitude: loc.coords.longitude,
        });
        if (geo && geo[0] && !addressConfirmed) {
          setDetectedAddress({
            village: geo[0].city || geo[0].subregion || geo[0].name || '',
            tehsil: geo[0].subregion || '',
            district: geo[0].district || geo[0].region || '',
            postalCode: geo[0].postalCode || '',
          });
        }
      } catch {
        // Reverse geocode optional; never discard GPS or entered data
      }
      Alert.alert('GPS Captured / जीपीएस कैप्चर हुआ', 'Farm GPS location updated.');
    } catch (e) {
      Alert.alert('GPS Error', e?.message || 'Unable to capture GPS location.');
    }
  };

  const applyDetectedAddress = () => {
    if (!detectedAddress) return;
    setForm((prev) => ({
      ...prev,
      village: prev.village || detectedAddress.village,
      tehsil: prev.tehsil || detectedAddress.tehsil,
      district: prev.district || detectedAddress.district,
    }));
    setAddressConfirmed(true);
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
    if (saving) return;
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
    if (saving) return;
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

  const feedBrands = useMemo(() => {
    const base = ['Homemade / घर का बना', ...products.map((p) => p.name), 'Other / अन्य'];
    const needle = brandSearch.trim().toLowerCase();
    return needle ? base.filter((b) => b.toLowerCase().includes(needle)) : base;
  }, [products, brandSearch]);

  const filteredProducts = useMemo(() => {
    const needle = prodSearch.trim().toLowerCase();
    return needle ? products.filter((p) => p.name.toLowerCase().includes(needle)) : products;
  }, [products, prodSearch]);

  const updateExpectedQty = (val, unit = reqUnit, bagKg = bagSizeKg) => {
    const clean = val.replace(/[^0-9.]/g, '');
    setRawReqInput(clean);
    if (clean === '') {
      setField('expected_monthly_qty', '');
      return;
    }
    const num = Number(clean);
    if (!Number.isFinite(num)) return;
    if (unit === 'bags') {
      const bKg = Number(bagKg) || 50;
      setField('expected_monthly_qty', String(Math.round(num * bKg * 100) / 100));
    } else {
      setField('expected_monthly_qty', clean);
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.center}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.loadingText}>Loading Farmer Survey...</Text>
      </SafeAreaView>
    );
  }

  const fmtDisplay = (val, unit = '') =>
    val === '' || val === null || val === undefined ? 'Not Available' : `${val}${unit ? ` ${unit}` : ''}`;

  if (showSummary) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => setShowSummary(false)} style={styles.backBtn}>
            <MaterialIcons name="arrow-back" size={24} color="#0f172a" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Review Survey / समीक्षा करें</Text>
        </View>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
          {[
            {
              stepNum: 1,
              title: '1. Farmer Information & Address',
              lines: [
                `Farmer: ${form.farmer_name || '—'} (${form.mobile || '—'})`,
                `Farm: ${form.farm_name || '—'}`,
                `Village / Tehsil / District: ${[form.village, form.tehsil, form.district].filter(Boolean).join(', ') || '—'}`,
                `GPS: ${form.farm_latitude ? `${Number(form.farm_latitude).toFixed(4)}, ${Number(form.farm_longitude).toFixed(4)}` : 'Not Captured'}`,
              ],
            },
            {
              stepNum: 2,
              title: '2. Animal Count Summary',
              lines: [
                `Adult Cows: ${fmtDisplay(form.total_adult_cows)} (Milking: ${fmtDisplay(form.milking_cows)})`,
                `Adult Buffaloes: ${fmtDisplay(form.total_adult_buffaloes)} (Milking: ${fmtDisplay(form.milking_buffaloes)})`,
                `Dry: ${fmtDisplay(form.dry_animals)} | Pregnant: ${fmtDisplay(form.pregnant_animals)} | Calves & Heifers: ${fmtDisplay(form.calves_heifers)}`,
              ],
            },
            {
              stepNum: 3,
              title: '3. Milk Production & Quality',
              lines: [
                `Cow Milk: ${fmtDisplay(form.daily_cow_milk_litres, 'L/day')} | Fat: ${fmtDisplay(form.cow_milk_fat_pct, '%')}`,
                `Buffalo Milk: ${fmtDisplay(form.daily_buffalo_milk_litres, 'L/day')} | Fat: ${fmtDisplay(form.buffalo_milk_fat_pct, '%')}`,
                `Source: ${form.fat_measurement_source || 'Not Available'} | Channel: ${form.milk_selling_channel || 'Not Available'}`,
              ],
            },
            {
              stepNum: 4,
              title: '4. Feeding Practices',
              lines: [
                `Feed Brand: ${form.current_feed_brand || 'Not Available'}`,
                `Concentrate: ${fmtDisplay(form.daily_concentrate_kg, 'kg/day')} | Monthly Spend: ${fmtDisplay(form.monthly_feed_expenditure, '₹')}`,
                `Green / Dry Fodder: ${form.green_fodder_availability || '—'} / ${form.dry_fodder_availability || '—'}`,
                `Mineral / Bypass Fat / Protein: ${form.mineral_mixture_usage || '—'} / ${form.bypass_fat_usage || '—'} / ${form.bypass_protein_usage || '—'}`,
              ],
            },
            {
              stepNum: 5,
              title: '5. Farmer Problems',
              lines: [
                `Selected: ${form.farmer_problems.length ? form.farmer_problems.join(', ') : 'None'}`,
                ...(form.problems_notes ? [`Notes: ${form.problems_notes}`] : []),
              ],
            },
            {
              stepNum: 6,
              title: '6. Products Discussed & Follow-up',
              lines: [
                `Products: ${form.products_discussed.length ? form.products_discussed.join(', ') : 'None'}`,
                `Interest: ${form.interest_level || 'Not Rated'} | Decision Maker: ${form.decision_maker || '—'}`,
                `Expected Req: ${fmtDisplay(form.expected_monthly_qty, 'kg/month')} | Follow-up: ${form.next_follow_up_date || 'Not Set'}`,
              ],
            },
          ].map((sec) => (
            <View key={sec.stepNum} style={styles.summaryCard}>
              <View style={styles.summaryCardHeader}>
                <Text style={styles.summaryTitle}>{sec.title}</Text>
                <TouchableOpacity
                  style={styles.editLinkBtn}
                  onPress={() => {
                    setShowSummary(false);
                    setStep(sec.stepNum);
                  }}
                >
                  <MaterialIcons name="edit" size={16} color={colors.primary} />
                  <Text style={styles.editLinkText}>Edit</Text>
                </TouchableOpacity>
              </View>
              {sec.lines.map((line, i) => (
                <Text key={i} style={styles.summaryText}>{line}</Text>
              ))}
            </View>
          ))}
        </ScrollView>
        <View style={styles.footer}>
          <TouchableOpacity style={styles.secondaryBtn} onPress={() => setShowSummary(false)}>
            <Text style={styles.secondaryBtnText}>Back</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.primaryBtn} onPress={handleSubmitFinal} disabled={saving}>
            <Text style={styles.primaryBtnText}>{saving ? 'Saving...' : 'Submit Survey / सबमिट करें'}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const cowsNum = Number(form.total_adult_cows) || 0;
  const buffNum = Number(form.total_adult_buffaloes) || 0;

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <MaterialIcons name="close" size={24} color="#0f172a" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>First Visit Farmer Survey</Text>
          <Text style={styles.stepSubtitle}>{STEP_TITLES[step - 1]}</Text>
        </View>
        <TouchableOpacity onPress={handleSaveDraft} style={styles.draftBtn} disabled={saving}>
          <Text style={styles.draftBtnText}>Save Draft</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.progressBarBg}>
        <View style={[styles.progressBarFill, { width: `${(step / 6) * 100}%` }]} />
      </View>

      {errorMsg && (
        <View style={styles.errorBanner}>
          <Text style={styles.errorText}>{errorMsg}</Text>
        </View>
      )}

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        {step === 1 && (
          <>
            <Text style={styles.fieldLabel}>Farmer Name / किसान का नाम</Text>
            <TextInput style={styles.input} value={form.farmer_name} onChangeText={(v) => setField('farmer_name', v)} placeholder="Farmer Name" />

            <Text style={styles.fieldLabel}>Mobile Number / मोबाइल नंबर</Text>
            <TextInput style={styles.input} keyboardType="phone-pad" value={form.mobile} onChangeText={(v) => setField('mobile', v)} placeholder="10-digit Mobile" />

            <TouchableOpacity style={styles.gpsBtn} onPress={captureFarmGps}>
              <MaterialIcons name="my-location" size={20} color="#fff" />
              <Text style={styles.gpsBtnText}>
                {form.farm_latitude ? 'Re-capture Farm GPS / जीपीएस पुनः लें' : 'Capture Farm GPS / जीपीएस लोकेशन लें'}
              </Text>
            </TouchableOpacity>
            {form.farm_latitude && (
              <Text style={styles.gpsStatus}>
                Captured: {Number(form.farm_latitude).toFixed(4)}, {Number(form.farm_longitude).toFixed(4)}
              </Text>
            )}

            {detectedAddress && !addressConfirmed && (
              <View style={styles.addrCard}>
                <Text style={styles.addrTitle}>Detected Address / अनुमानित पता</Text>
                <Text style={styles.addrBody}>
                  {[detectedAddress.village, detectedAddress.tehsil, detectedAddress.district, detectedAddress.postalCode].filter(Boolean).join(', ')}
                </Text>
                <TouchableOpacity style={styles.confirmAddrBtn} onPress={applyDetectedAddress}>
                  <MaterialIcons name="check" size={16} color="#fff" />
                  <Text style={styles.confirmAddrText}>Tap to Confirm Address</Text>
                </TouchableOpacity>
              </View>
            )}

            <Text style={styles.fieldLabel}>Village / गांव</Text>
            <TextInput style={styles.input} value={form.village} onChangeText={(v) => { setAddressConfirmed(true); setField('village', v); }} placeholder="Village" />

            <Text style={styles.fieldLabel}>Tehsil / तहसील</Text>
            <TextInput style={styles.input} value={form.tehsil} onChangeText={(v) => { setAddressConfirmed(true); setField('tehsil', v); }} placeholder="Tehsil" />

            <Text style={styles.fieldLabel}>District / जिला</Text>
            <TextInput style={styles.input} value={form.district} onChangeText={(v) => { setAddressConfirmed(true); setField('district', v); }} placeholder="District" />

            <Text style={styles.fieldLabel}>Farm Name (Optional) / डेयरी का नाम</Text>
            <TextInput style={styles.input} value={form.farm_name} onChangeText={(v) => setField('farm_name', v)} placeholder="Optional" />
          </>
        )}

        {step === 2 && (
          <>
            <View style={styles.infoNote}>
              <Text style={styles.infoNoteText}>
                Milking, Dry, and Pregnant are status categories of adult animals — do not add them to Total Adult Cows/Buffaloes.
              </Text>
            </View>
            <View style={styles.summaryPill}>
              <Text style={styles.summaryPillText}>
                Total Adult Cows: {cowsNum}  |  Total Adult Buffaloes: {buffNum}
              </Text>
            </View>
            <CounterCard label="Adult Cows / कुल गाय" value={form.total_adult_cows} onChange={(v) => setField('total_adult_cows', v)} />
            <CounterCard label="Adult Buffaloes / कुल भैंस" value={form.total_adult_buffaloes} onChange={(v) => setField('total_adult_buffaloes', v)} />
            <CounterCard label="Milking Cows / दुधारू गाय" value={form.milking_cows} onChange={(v) => setField('milking_cows', v)} />
            <CounterCard label="Milking Buffaloes / दुधारू भैंस" value={form.milking_buffaloes} onChange={(v) => setField('milking_buffaloes', v)} />
            <CounterCard label="Dry Animals / सूखे पशु" value={form.dry_animals} onChange={(v) => setField('dry_animals', v)} />
            <CounterCard label="Pregnant Animals / गाभिन पशु" value={form.pregnant_animals} onChange={(v) => setField('pregnant_animals', v)} />
            <CounterCard label="Calves & Heifers / बछड़े-बछड़ियां" value={form.calves_heifers} onChange={(v) => setField('calves_heifers', v)} />
          </>
        )}

        {step === 3 && (
          <>
            {cowsNum === 0 && form.total_adult_cows !== '' ? (
              <View style={styles.infoNote}><Text style={styles.infoNoteText}>Cow count is 0 — cow milk section can be skipped.</Text></View>
            ) : (
              <>
                <DecimalFieldCard label="Daily Cow Milk / गाय का दैनिक दूध" unit="L/day" value={form.daily_cow_milk_litres} onChange={(v) => setField('daily_cow_milk_litres', v)} />
                <DecimalFieldCard label="Cow Milk Fat / गाय दूध फैट" unit="%" value={form.cow_milk_fat_pct} onChange={(v) => setField('cow_milk_fat_pct', v)} />
              </>
            )}

            {buffNum === 0 && form.total_adult_buffaloes !== '' ? (
              <View style={styles.infoNote}><Text style={styles.infoNoteText}>Buffalo count is 0 — buffalo milk section can be skipped.</Text></View>
            ) : (
              <>
                <DecimalFieldCard label="Daily Buffalo Milk / भैंस का दैनिक दूध" unit="L/day" value={form.daily_buffalo_milk_litres} onChange={(v) => setField('daily_buffalo_milk_litres', v)} />
                <DecimalFieldCard label="Buffalo Milk Fat / भैंस दूध फैट" unit="%" value={form.buffalo_milk_fat_pct} onChange={(v) => setField('buffalo_milk_fat_pct', v)} />
              </>
            )}

            <DecimalFieldCard label="Morning Milk / सुबह का दूध (Optional)" unit="L" value={form.morning_milk_litres} onChange={(v) => setField('morning_milk_litres', v)} />
            <DecimalFieldCard label="Evening Milk / शाम का दूध (Optional)" unit="L" value={form.evening_milk_litres} onChange={(v) => setField('evening_milk_litres', v)} />

            <TapOptionGrid label="Measurement Source / माप स्रोत" options={MEASUREMENT_SOURCES} selectedValue={form.fat_measurement_source} onSelect={(v) => setField('fat_measurement_source', v)} />
            <TapOptionGrid label="Milk Selling Channel / दूध बिक्री माध्यम" options={MILK_CHANNELS} selectedValue={form.milk_selling_channel} onSelect={(v) => setField('milk_selling_channel', v)} />
          </>
        )}

        {step === 4 && (
          <>
            <Text style={styles.fieldLabel}>Current Feed Brand / वर्तमान पशु आहार ब्रांड</Text>
            <TextInput
              style={styles.input}
              placeholder="Search feed brand..."
              value={brandSearch}
              onChangeText={setBrandSearch}
            />
            <TapOptionGrid options={feedBrands} selectedValue={form.current_feed_brand} onSelect={(v) => setField('current_feed_brand', v)} />

            <DecimalFieldCard label="Daily Concentrate Feed / दैनिक दाना मात्रा" unit="kg/day" value={form.daily_concentrate_kg} onChange={(v) => setField('daily_concentrate_kg', v)} />
            <DecimalFieldCard label="Monthly Feed Expense / मासिक आहार खर्च" unit="₹" value={form.monthly_feed_expenditure} onChange={(v) => setField('monthly_feed_expenditure', v)} />

            <TapOptionGrid label="Green Fodder Availability / हरा चारा" options={FODDER_OPTIONS} selectedValue={form.green_fodder_availability} onSelect={(v) => setField('green_fodder_availability', v)} />
            <TapOptionGrid label="Dry Fodder Availability / सूखा चारा" options={FODDER_OPTIONS} selectedValue={form.dry_fodder_availability} onSelect={(v) => setField('dry_fodder_availability', v)} />
            <TapOptionGrid label="Mineral Mixture Usage / मिनरल मिक्सचर" options={USAGE_OPTIONS} selectedValue={form.mineral_mixture_usage} onSelect={(v) => setField('mineral_mixture_usage', v)} />
            <TapOptionGrid label="Bypass Fat Usage / बाईपास फैट" options={USAGE_OPTIONS} selectedValue={form.bypass_fat_usage} onSelect={(v) => setField('bypass_fat_usage', v)} />
            <TapOptionGrid label="Bypass Protein Usage / बाईपास प्रोटीन" options={USAGE_OPTIONS} selectedValue={form.bypass_protein_usage} onSelect={(v) => setField('bypass_protein_usage', v)} />
          </>
        )}

        {step === 5 && (
          <>
            <TapOptionGrid
              label="Select Farmer Problems (Multi-select) / किसान की समस्याएं चुनें"
              options={FARMER_PROBLEM_OPTIONS.map((p) => ({ value: p, label: PROBLEM_LABELS[p] || p }))}
              selectedValue={form.farmer_problems}
              onSelect={(v) => setField('farmer_problems', toggleFarmerProblemSelection(form.farmer_problems, v))}
              multi
            />

            {!form.farmer_problems.includes('Other') && !showRemarks && (
              <TouchableOpacity style={styles.addNoteBtn} onPress={() => setShowRemarks(true)}>
                <MaterialIcons name="add" size={18} color={colors.primary} />
                <Text style={styles.addNoteText}>Add Observation / टिप्पणी जोड़ें</Text>
              </TouchableOpacity>
            )}

            {(form.farmer_problems.includes('Other') || showRemarks || !!form.problems_notes) && (
              <>
                <Text style={styles.fieldLabel}>Problem Notes / समस्या टिप्पणी</Text>
                <TextInput
                  style={[styles.input, { height: 80, textAlignVertical: 'top' }]}
                  multiline
                  value={form.problems_notes}
                  onChangeText={(v) => setField('problems_notes', v)}
                  placeholder="Optional observation..."
                />
              </>
            )}
          </>
        )}

        {step === 6 && (
          <>
            <Text style={styles.fieldLabel}>Products Discussed (Approved Master) / चर्चा किए गए उत्पाद</Text>
            <TextInput
              style={styles.input}
              placeholder="Search approved products..."
              value={prodSearch}
              onChangeText={setProdSearch}
            />
            {filteredProducts.length > 0 ? (
              <TapOptionGrid
                options={filteredProducts.map((p) => p.name)}
                selectedValue={form.products_discussed}
                onSelect={toggleProduct}
                multi
              />
            ) : (
              <Text style={styles.helperText}>No matching products found.</Text>
            )}

            <TapOptionGrid
              label="Farmer Interest Level / किसान की रुचि"
              options={[...INTEREST_LEVELS, 'Not Rated']}
              selectedValue={form.interest_level || 'Not Rated'}
              onSelect={(v) => setField('interest_level', v === 'Not Rated' ? '' : v)}
            />

            <View style={styles.decimalCard}>
              <View style={styles.decimalHeader}>
                <Text style={styles.fieldLabel}>Expected Monthly Requirement / मासिक आवश्यकता</Text>
              </View>
              <View style={[styles.chipWrap, { marginBottom: 8 }]}>
                {['kg', 'bags'].map((u) => (
                  <TouchableOpacity
                    key={u}
                    style={[styles.tapCard, reqUnit === u && styles.tapCardActive]}
                    onPress={() => {
                      setReqUnit(u);
                      updateExpectedQty(rawReqInput, u, bagSizeKg);
                    }}
                  >
                    <Text style={[styles.tapCardText, reqUnit === u && styles.tapCardTextActive]}>
                      {u === 'kg' ? 'Kilograms (kg)' : 'Bags'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              {reqUnit === 'bags' && (
                <View style={styles.decimalInputRow}>
                  <Text style={styles.helperText}>Bag Size (kg): </Text>
                  <TextInput
                    style={[styles.input, { flex: 1, marginBottom: 8 }]}
                    keyboardType="decimal-pad"
                    value={bagSizeKg}
                    onChangeText={(b) => {
                      const clean = b.replace(/[^0-9.]/g, '');
                      setBagSizeKg(clean);
                      updateExpectedQty(rawReqInput, 'bags', clean);
                    }}
                  />
                </View>
              )}
              <View style={styles.decimalInputRow}>
                <TextInput
                  style={styles.decimalInput}
                  keyboardType="decimal-pad"
                  placeholder="Enter quantity..."
                  value={rawReqInput}
                  onChangeText={(t) => updateExpectedQty(t, reqUnit, bagSizeKg)}
                />
                <Text style={styles.unitBadge}>{reqUnit}</Text>
              </View>
              {form.expected_monthly_qty ? (
                <Text style={styles.helperText}>Saved as {form.expected_monthly_qty} kg/month</Text>
              ) : null}
            </View>

            <TapOptionGrid label="Decision Maker / निर्णयकर्ता" options={DECISION_MAKERS} selectedValue={form.decision_maker} onSelect={(v) => setField('decision_maker', v)} />

            <Text style={styles.fieldLabel}>Next Follow-up Date / अगली फॉलो-अप तिथि</Text>
            <View style={[styles.chipWrap, { marginBottom: 8 }]}>
              {[
                { label: 'Tomorrow / कल', days: 1 },
                { label: 'In 3 Days / 3 दिन बाद', days: 3 },
                { label: 'Next Week / अगले सप्ताह', days: 7 },
              ].map((q) => {
                const target = resolveQuickFollowUpDate(q.days);
                const active = form.next_follow_up_date === target;
                return (
                  <TouchableOpacity
                    key={q.days}
                    style={[styles.tapCard, active && styles.tapCardActive]}
                    onPress={() => setField('next_follow_up_date', target)}
                  >
                    <Text style={[styles.tapCardText, active && styles.tapCardTextActive]}>{q.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <TextInput style={styles.input} value={form.next_follow_up_date} onChangeText={(v) => setField('next_follow_up_date', v)} placeholder="YYYY-MM-DD" />

            <Text style={styles.fieldLabel}>Salesman Remarks / सेल्समैन टिप्पणी</Text>
            <TextInput style={[styles.input, { height: 70, textAlignVertical: 'top' }]} multiline value={form.salesman_remarks} onChangeText={(v) => setField('salesman_remarks', v)} placeholder="Remarks..." />
          </>
        )}
      </ScrollView>

      <View style={styles.footer}>
        {step > 1 ? (
          <TouchableOpacity style={styles.secondaryBtn} onPress={() => setStep((s) => s - 1)}>
            <Text style={styles.secondaryBtnText}>Back / पीछे</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity style={styles.secondaryBtn} onPress={() => navigation.goBack()}>
            <Text style={styles.secondaryBtnText}>Complete Later</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity style={styles.primaryBtn} onPress={handleNext}>
          <Text style={styles.primaryBtnText}>{step < 6 ? 'Continue / आगे बढ़ें' : 'Review / समीक्षा करें'}</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#f8fafc' },
  loadingText: { marginTop: 12, color: '#64748b' },
  header: { flexDirection: 'row', alignItems: 'center', padding: 14, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e2e8f0' },
  backBtn: { marginRight: 10, padding: 6 },
  headerTitle: { fontSize: 16, fontWeight: '700', color: '#0f172a' },
  stepSubtitle: { fontSize: 12, color: '#475569', marginTop: 2 },
  draftBtn: { paddingHorizontal: 12, paddingVertical: 8, backgroundColor: '#e0f2fe', borderRadius: 8, minHeight: 40, justifyContent: 'center' },
  draftBtnText: { fontSize: 12, fontWeight: '700', color: '#0369a1' },
  progressBarBg: { height: 5, backgroundColor: '#e2e8f0' },
  progressBarFill: { height: 5, backgroundColor: colors.primary },
  errorBanner: { backgroundColor: '#fef2f2', padding: 10, borderBottomWidth: 1, borderBottomColor: '#fecaca' },
  errorText: { color: '#b91c1c', fontSize: 13, fontWeight: '600' },
  scroll: { flex: 1 },
  scrollContent: { padding: 16, paddingBottom: 32 },
  fieldGroup: { marginBottom: 14 },
  fieldLabel: { fontSize: 13, fontWeight: '700', color: '#334155', marginBottom: 6 },
  input: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#cbd5e1', borderRadius: rounded.md || 10, padding: 12, marginBottom: 12, fontSize: 15, color: '#0f172a', minHeight: 48 },
  gpsBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: '#0284c7', padding: 14, borderRadius: rounded.md || 10, marginBottom: 8, minHeight: 48 },
  gpsBtnText: { color: '#fff', fontWeight: '700', marginLeft: 8, fontSize: 14 },
  gpsStatus: { fontSize: 12, color: '#047857', marginBottom: 12, fontWeight: '600' },
  addrCard: { backgroundColor: '#ecfdf5', borderWidth: 1, borderColor: '#a7f3d0', borderRadius: 10, padding: 12, marginBottom: 12 },
  addrTitle: { fontSize: 13, fontWeight: '700', color: '#065f46' },
  addrBody: { fontSize: 13, color: '#047857', marginVertical: 4 },
  confirmAddrBtn: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', backgroundColor: '#059669', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, marginTop: 4 },
  confirmAddrText: { color: '#fff', fontSize: 12, fontWeight: '700', marginLeft: 4 },
  infoNote: { backgroundColor: '#eff6ff', borderWidth: 1, borderColor: '#bfdbfe', borderRadius: 8, padding: 10, marginBottom: 12 },
  infoNoteText: { fontSize: 12, color: '#1e40af' },
  summaryPill: { backgroundColor: '#e2e8f0', padding: 10, borderRadius: 8, marginBottom: 12, alignItems: 'center' },
  summaryPillText: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  counterCard: { backgroundColor: '#fff', borderRadius: 10, padding: 12, marginBottom: 10, borderWidth: 1, borderColor: '#e2e8f0', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  counterLabel: { flex: 1, fontSize: 14, fontWeight: '600', color: '#0f172a', paddingRight: 8 },
  counterRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  counterBtn: { width: 48, height: 48, borderRadius: 10, backgroundColor: '#f1f5f9', justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: '#cbd5e1' },
  counterBtnPlus: { backgroundColor: colors.primary, borderColor: colors.primary },
  counterInput: { width: 52, height: 48, textAlign: 'center', fontSize: 17, fontWeight: '700', color: '#0f172a', borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 8, backgroundColor: '#fff' },
  decimalCard: { backgroundColor: '#fff', borderRadius: 10, padding: 12, marginBottom: 12, borderWidth: 1, borderColor: '#e2e8f0' },
  decimalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  decimalInputRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  decimalInput: { flex: 1, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 8, padding: 10, fontSize: 16, fontWeight: '600', color: '#0f172a', minHeight: 48 },
  unitBadge: { fontSize: 13, fontWeight: '700', color: '#475569', backgroundColor: '#f1f5f9', paddingHorizontal: 10, paddingVertical: 12, borderRadius: 8 },
  naBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: '#f1f5f9', borderWidth: 1, borderColor: '#cbd5e1' },
  naBtnActive: { backgroundColor: '#475569', borderColor: '#475569' },
  naBtnText: { fontSize: 11, fontWeight: '700', color: '#475569' },
  naBtnTextActive: { color: '#fff' },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tapCard: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 12, minHeight: 48, borderRadius: 10, backgroundColor: '#fff', borderWidth: 1, borderColor: '#cbd5e1' },
  tapCardActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  tapCardText: { fontSize: 13, color: '#1e293b', fontWeight: '600' },
  tapCardTextActive: { color: '#fff', fontWeight: '700' },
  addNoteBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 10 },
  addNoteText: { color: colors.primary, fontWeight: '700', fontSize: 13 },
  helperText: { fontSize: 12, color: '#64748b', marginTop: 4 },
  summaryCard: { backgroundColor: '#fff', borderRadius: 10, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: '#e2e8f0' },
  summaryCardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  summaryTitle: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  editLinkBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, padding: 4 },
  editLinkText: { color: colors.primary, fontSize: 13, fontWeight: '700' },
  summaryText: { fontSize: 13, color: '#334155', marginBottom: 3 },
  footer: { flexDirection: 'row', padding: 12, backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: '#e2e8f0', gap: 10 },
  secondaryBtn: { flex: 1, padding: 14, borderRadius: 10, borderWidth: 1, borderColor: '#cbd5e1', alignItems: 'center', minHeight: 48, justifyContent: 'center' },
  secondaryBtnText: { fontWeight: '700', color: '#334155' },
  primaryBtn: { flex: 1.5, padding: 14, borderRadius: 10, backgroundColor: colors.primary, alignItems: 'center', minHeight: 48, justifyContent: 'center' },
  primaryBtnText: { fontWeight: '700', color: '#fff' },
});
