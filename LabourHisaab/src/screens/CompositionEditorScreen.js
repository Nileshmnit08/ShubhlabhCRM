// Composition Material Opening — party and batch, then ingredients one by one.
// A draft is saved on the phone after every change. Once submitted it cannot be opened again,
// except by a CRM admin (route.params.adminRecord), who corrects it online with a reason.

import React, { useState } from 'react';
import { View, Text, TextInput, ScrollView, TouchableOpacity, Modal, Alert, StyleSheet, KeyboardAvoidingView, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CheckCircle2, Clock, Pencil, Trash2 } from 'lucide-react-native';
import theme from '../constants/theme';
import { useComposition } from '../context/CompositionContext';
import { makeUuid } from '../services/CloudSync';
import { headerError, ingredientError, ingredientKg, openingTotals, submitError, formatKg, parseQuantity, pickMeshType } from '../utils/composition';
import { todayYmd, formatHindiDate } from '../utils/dates';
import { canOpen } from '../services/CompositionSync';
import DatePickerModal from '../components/DatePickerModal';
import { formatIstDateTime } from '../utils/dailyRegister';
import SearchPickerModal from '../components/SearchPickerModal';
import NewMaterialModal from '../components/NewMaterialModal';
import NewBrandModal from '../components/NewBrandModal';
import { BigButton, ScreenHeader, StatusChip } from '../components/compositionUi';

const ADD_MATERIAL_LABEL = '+ नया कच्चा माल जोड़ें (Add New Raw Material)';
const ADD_BRAND_LABEL = '+ नया ब्रांड जोड़ें (Add New Brand)';
const EMPTY_MASTER_TEXT = 'सूची खाली है — इंटरनेट चालू करके सिंक करें (List not downloaded yet. Connect and sync).';

export default function CompositionEditorScreen({ navigation, route }) {
  const { records, masters, materialRows, newMaterials, user, edit, create, discard, sync, resolveConflict, addMaterial, isAdmin, adminSave, addBrand, brandRows, meshTypes } = useComposition();
  const insets = useSafeAreaInsets();
  const [id, setId] = useState(route.params?.id || null);
  const [adminRecord, setAdminRecord] = useState(route.params?.adminRecord || null); // in memory only
  const record = adminRecord || records.find((r) => r.id === id) || null;

  const [form, setForm] = useState({
    customerId: null, customerName: '', productionDate: todayYmd(), batchRef: '', remarks: '',
    brandId: null, brandName: '', meshType: null, meshTypeName: '', molassesGrade: null,
  });
  const [correction, setCorrection] = useState(null); // edited copy of a submitted record
  const [draftLine, setDraftLine] = useState(null);
  const [picker, setPicker] = useState(null); // 'customer' | 'brand' | 'newBrand' | 'mesh' | 'material' | 'newMaterial'
  const [newName, setNewName] = useState('');
  const [dateOpen, setDateOpen] = useState(false);
  const [reasonFor, setReasonFor] = useState(null); // 'correction' | 'mine'
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const view = correction || record;
  // Data entry only: a submitted (or vanished) record is not shown.
  const hidden = adminRecord ? !isAdmin : Boolean(id) && (!record || !canOpen(record));
  const editable = Boolean(view) && !record?.conflict && (!adminRecord || Boolean(correction));
  const header = view || form;
  const totals = openingTotals(view?.ingredients);
  const meshType = meshTypes.find((t) => t.code === header.meshType);
  const headerLocked = Boolean(view) && !editable;
  const selectBrand = (b) => { change({ brandId: b.id, brandName: b.name }); setPicker(null); };

  const run = async (fn) => {
    if (busy) return;
    setBusy(true);
    try { await fn(); } catch (e) { Alert.alert('त्रुटि (Error)', e?.message || String(e)); } finally { setBusy(false); }
  };

  // Drafts are written to the phone at once; corrections wait for "Save correction".
  const change = (patch) => {
    if (!view) { setForm((f) => ({ ...f, ...patch })); return; }
    if (correction) { setCorrection((c) => ({ ...c, ...patch })); return; }
    edit(record.id, patch).catch((e) => Alert.alert('सहेजा नहीं जा सका (Not saved)', e?.message || String(e)));
  };

  const createOpening = () => {
    const error = headerError(form);
    if (error) return Alert.alert('अधूरी जानकारी', error);
    const duplicate = records.find((r) => r.customerId === form.customerId && r.productionDate === form.productionDate
      && r.batchRef.trim().toLowerCase() === form.batchRef.trim().toLowerCase());
    if (duplicate) return Alert.alert('पहले से दर्ज (Already recorded)', 'इस पार्टी, तारीख और बैच का रिकॉर्ड पहले से है।');
    return run(async () => { setId(await create(form)); });
  };

  const openLine = (line) => setDraftLine(line
    ? { ...line, bagWeightKg: String(line.bagWeightKg), bags: String(line.bags) }
    : { id: makeUuid(), rawMaterialId: null, rawMaterialName: '', bagWeightKg: '', bags: '', openingStatus: 'Opened', remarks: '', isNew: true });

  const saveLine = (addNext) => {
    const error = ingredientError(draftLine);
    if (error) return Alert.alert('जांचें', error);
    const { isNew, ...line } = draftLine;
    line.bagWeightKg = parseQuantity(line.bagWeightKg);
    line.bags = parseQuantity(line.bags);
    line.openedAt = line.openingStatus === 'Opened' ? line.openedAt || new Date().toISOString() : null;
    line.enteredByName = line.enteredByName || masters.user_name || user.email;
    const lines = view.ingredients;
    change({ ingredients: isNew ? [...lines, line] : lines.map((i) => (i.id === line.id ? line : i)) });
    setDraftLine(null);
    if (addNext) { openLine(null); setPicker('material'); }
    return null;
  };

  const selectMaterial = (m) => {
    setDraftLine((l) => ({
      ...l, rawMaterialId: m.id, rawMaterialName: m.name,
      bagWeightKg: l.bagWeightKg || (m.default_bag_weight_kg ? String(Number(m.default_bag_weight_kg)) : ''),
    }));
    setPicker(null);
  };

  const addNewMaterial = (name) => { setNewName(name); setPicker('newMaterial'); };

  const removeLine = (line) => Alert.alert('हटाएं? (Remove)', line.rawMaterialName, [
    { text: 'नहीं', style: 'cancel' },
    { text: 'हटाएं', style: 'destructive', onPress: () => change({ ingredients: view.ingredients.filter((i) => i.id !== line.id) }) },
  ]);

  const submit = () => {
    const error = submitError(record, { meshTypes });
    if (error) return Alert.alert('जमा नहीं हो सकता', error);
    return Alert.alert(
      'जमा करें? (Submit Opening)',
      'जमा करने के बाद यह रिकॉर्ड दोबारा नहीं खुलेगा।\nYou cannot open it again after submitting.',
      [
        { text: 'रुकें', style: 'cancel' },
        { text: 'जमा करें', onPress: confirmSubmit },
      ],
    );
  };

  // "Submitted" is only said once the server has it; a refusal stays on screen to be fixed.
  const confirmSubmit = () => run(async () => {
    const openingId = record.id;
    await edit(openingId, { status: 'Submitted' });
    const out = await sync();
    if (out?.submittedIds.includes(openingId)) {
      navigation.goBack();
      Alert.alert('जमा हो गया', 'Composition opening successfully submitted.');
    } else if (!out || out.offline) {
      navigation.goBack();
      Alert.alert('फ़ोन पर सुरक्षित (Saved)', 'इंटरनेट आने पर जमा होगा।\nIt will be submitted when the phone is online.');
    }
  });

  const saveDraft = () => run(async () => {
    await edit(record.id, {});
    sync();
    Alert.alert('सहेजा गया (Saved)', 'ड्राफ्ट फ़ोन पर सुरक्षित है। इंटरनेट होने पर CRM में भेजा जाएगा।');
  });

  const askReason = (kind) => {
    if (kind === 'correction' && correction.status === 'Submitted') {
      const error = submitError(correction, { meshTypes, classify: Boolean(adminRecord?.brandId) });
      if (error) return Alert.alert('जांचें', error);
    }
    setReason('');
    return setReasonFor(kind);
  };

  const confirmReason = () => {
    const text = reason.trim();
    if (!text) return Alert.alert('कारण भरें', 'सुधार का कारण लिखें (Enter the reason).');
    const kind = reasonFor;
    setReasonFor(null);
    return run(async () => {
      if (kind === 'mine') { await resolveConflict(record.id, 'mine', text); return; }
      setAdminRecord(await adminSave(correction, text));
      setCorrection(null);
    });
  };

  const discardDraft = () => Alert.alert('ड्राफ्ट रद्द करें? (Discard draft)', `${record.customerName} · ${record.batchRef}`, [
    { text: 'नहीं', style: 'cancel' },
    { text: 'रद्द करें', style: 'destructive', onPress: () => run(async () => { await discard(record); navigation.goBack(); }) },
  ]);

  if (hidden) {
    return (
      <View style={styles.page}>
        <ScreenHeader title="Composition Material Opening" onBack={() => navigation.goBack()} />
        <View style={{ padding: theme.spacing.xl, gap: theme.spacing.md }}>
          <Text style={styles.material}>{busy ? 'जमा हो रहा है… (Submitting)' : 'यह रिकॉर्ड अब उपलब्ध नहीं है (This opening is not available).'}</Text>
          <BigButton label="वापस (Back)" onPress={() => navigation.goBack()} />
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScreenHeader
        title={record ? record.customerName : 'नया रिकॉर्ड (New Opening)'}
        subtitle={record ? `बैच ${record.batchRef}` : 'Composition Material Opening'}
        onBack={() => navigation.goBack()}
      />

      <ScrollView contentContainerStyle={{ padding: theme.spacing.lg, paddingBottom: 40 + insets.bottom }} keyboardShouldPersistTaps="handled">
        {record ? <View style={styles.rowBetween}><StatusChip record={record} /></View> : null}
        {record?.syncError && record.syncError !== 'offline' ? <Text style={styles.error}>{record.syncError}</Text> : null}
        {adminRecord?.submittedAt ? <Text style={styles.meta}>जमा समय (Submitted at): {formatIstDateTime(adminRecord.submittedAt)}</Text> : null}

        {record?.conflict ? (
          <View style={styles.card}>
            <Text style={styles.label}>यह रिकॉर्ड कहीं और बदला गया है (Changed elsewhere). कौन सी कॉपी रखें?</Text>
            <BigButton label="मेरी कॉपी रखें (Keep mine)" onPress={() => askReason('mine')} />
            <BigButton tone="plain" label="सर्वर कॉपी लें (Use server copy)" onPress={() => run(() => resolveConflict(record.id, 'server'))} />
          </View>
        ) : null}

        <View style={styles.card}>
          <Text style={styles.label}>पार्टी / ग्राहक (Party)</Text>
          <TouchableOpacity style={styles.input} disabled={Boolean(view) && !editable} onPress={() => setPicker('customer')}>
            <Text style={header.customerName ? styles.value : styles.placeholder}>{header.customerName || 'पार्टी चुनें (Select party)'}</Text>
          </TouchableOpacity>

          <Text style={styles.label}>ब्रांड (Brand Name)</Text>
          <TouchableOpacity style={styles.input} disabled={headerLocked} onPress={() => setPicker('brand')}>
            <Text style={header.brandName ? styles.value : styles.placeholder}>{header.brandName || 'ब्रांड चुनें (Select brand)'}</Text>
          </TouchableOpacity>
          <MaterialSyncNote what="नया ब्रांड" material={header.brandId ? newMaterials.find((m) => m.tempId === header.brandId || m.serverId === header.brandId) : null} />

          <Text style={styles.label}>मेश / प्रोडक्ट टाइप (Mesh / Product Type)</Text>
          <TouchableOpacity style={styles.input} disabled={headerLocked} onPress={() => setPicker('mesh')}>
            <Text style={header.meshType ? styles.value : styles.placeholder}>{header.meshTypeName || meshType?.name || 'टाइप चुनें (Select type)'}</Text>
          </TouchableOpacity>

          {meshType?.has_grade ? (
            <>
              <Text style={styles.label}>शीरा ग्रेड (Molasses Grade)</Text>
              <View style={styles.pair}>
                {meshType.grades.map((g) => (
                  <TouchableOpacity key={g.code} disabled={headerLocked} style={[styles.toggle, header.molassesGrade === g.code && styles.toggleOpened]}
                    onPress={() => change({ molassesGrade: g.code })}>
                    <Text style={styles.value}>{g.name}</Text>
                    <Text style={styles.meta}>{g.name_hi}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </>
          ) : null}

          <Text style={styles.label}>प्रोडक्शन तारीख (Production date)</Text>
          <TouchableOpacity style={styles.input} disabled={Boolean(view) && !editable} onPress={() => setDateOpen(true)}>
            <Text style={styles.value}>{formatHindiDate(header.productionDate)}</Text>
          </TouchableOpacity>

          <Text style={styles.label}>बैच / रेफरेंस नंबर (Batch)</Text>
          <HeaderText key={`batch-${view?.id}-${Boolean(correction)}`} value={header.batchRef} editable={!view || editable} maxLength={60}
            onCommit={(batchRef) => change({ batchRef })} />

          <Text style={styles.label}>सुपरवाइज़र (Supervisor)</Text>
          <Text style={styles.readonly}>{record?.supervisorName || masters.user_name || user?.email}</Text>

          <Text style={styles.label}>टिप्पणी (Remarks, optional)</Text>
          <HeaderText key={`remarks-${view?.id}-${Boolean(correction)}`} value={header.remarks} editable={!view || editable} maxLength={1000}
            onCommit={(remarks) => change({ remarks })} />

          {!view ? <BigButton label="रिकॉर्ड बनाएं (Create Opening)" onPress={createOpening} disabled={busy} style={{ marginTop: theme.spacing.md }} /> : null}
        </View>

        {view ? (
          <>
            {view.ingredients.map((line, index) => (
              <View key={line.id} style={[styles.card, styles.line, line.openingStatus === 'Opened' ? styles.opened : styles.pending]}>
                <View style={styles.rowBetween}>
                  <Text style={styles.material}>{index + 1}. {line.rawMaterialName}</Text>
                  <View style={styles.badge}>
                    {line.openingStatus === 'Opened'
                      ? <CheckCircle2 size={16} color={theme.colors.success} />
                      : <Clock size={16} color={theme.colors.warning} />}
                    <Text style={{ fontWeight: '800', fontSize: 12, color: line.openingStatus === 'Opened' ? theme.colors.success : theme.colors.warning }}>
                      {line.openingStatus}
                    </Text>
                  </View>
                </View>
                <Text style={styles.quantity}>{formatKg(line.bagWeightKg)} kg × {line.bags} बोरी = {formatKg(ingredientKg(line))} kg</Text>
                <MaterialSyncNote material={newMaterials.find((m) => m.tempId === line.rawMaterialId || m.serverId === line.rawMaterialId)} />
                <Text style={styles.meta}>
                  {[line.openedAt ? formatIstDateTime(line.openedAt) : null, line.enteredByName, line.remarks].filter(Boolean).join(' · ')}
                </Text>
                {editable ? (
                  <View style={styles.actions}>
                    <TouchableOpacity style={styles.action} onPress={() => openLine(line)}>
                      <Pencil size={16} color={theme.colors.primaryDark} /><Text style={styles.actionText}>बदलें (Edit)</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.action} onPress={() => removeLine(line)}>
                      <Trash2 size={16} color={theme.colors.danger} /><Text style={[styles.actionText, { color: theme.colors.danger }]}>हटाएं</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}
              </View>
            ))}

            {editable ? (
              <BigButton label={view.ingredients.length ? '+ अगला माल जोड़ें (Add Next Ingredient)' : '+ माल जोड़ें (Add Ingredient)'}
                onPress={() => { openLine(null); setPicker('material'); }} style={{ marginBottom: theme.spacing.md }} />
            ) : null}

            <View style={styles.summary}>
              <Summary label="माल (Ingredients)" value={totals.count} />
              <Summary label="बोरी (Bags)" value={totals.bags} />
              <Summary label="कुल वजन (kg)" value={formatKg(totals.kg)} />
            </View>
            {totals.pending ? <Text style={styles.error}>{totals.pending} माल Pending है, कुल में शामिल नहीं।</Text> : null}

            {correction ? (
              <>
                <BigButton tone="green" label="सुधार सहेजें (Save Correction)" onPress={() => askReason('correction')} disabled={busy} />
                <BigButton tone="plain" label="रद्द करें (Cancel)" onPress={() => setCorrection(null)} style={{ marginTop: theme.spacing.sm }} />
              </>
            ) : adminRecord ? (
              <BigButton tone="plain" label="गलती सुधारें (Correct entry)" onPress={() => setCorrection({ ...adminRecord })} />
            ) : !record.conflict ? (
              <>
                <BigButton tone="green" label="जमा करें (Submit Opening)" onPress={submit} disabled={busy} />
                <BigButton tone="plain" label="ड्राफ्ट सहेजें (Save Draft)" onPress={saveDraft} disabled={busy} style={{ marginTop: theme.spacing.sm }} />
                <BigButton tone="danger" label="ड्राफ्ट रद्द करें (Discard)" onPress={discardDraft} disabled={busy} style={{ marginTop: theme.spacing.sm }} />
              </>
            ) : null}
          </>
        ) : null}
      </ScrollView>

      <IngredientModal
        line={picker ? null : draftLine}
        onChange={(patch) => setDraftLine((l) => ({ ...l, ...patch }))}
        onPickMaterial={() => setPicker('material')}
        onAddMaterial={() => addNewMaterial('')}
        onSave={saveLine}
        onClose={() => setDraftLine(null)}
        bottom={insets.bottom}
      />

      <SearchPickerModal
        visible={picker === 'customer'} title="पार्टी चुनें (Select Party)" rows={masters.customers} emptyText={EMPTY_MASTER_TEXT}
        onClose={() => setPicker(null)}
        onPick={(c) => { change({ customerId: c.id, customerName: c.name }); setPicker(null); }}
      />
      <SearchPickerModal
        visible={picker === 'material'} title="कच्चा माल चुनें (Raw Material)" rows={materialRows} emptyText={EMPTY_MASTER_TEXT}
        onClose={() => { setPicker(null); if (draftLine && !draftLine.rawMaterialId) setDraftLine(null); }}
        onPick={selectMaterial}
        addLabel={ADD_MATERIAL_LABEL} onAdd={addNewMaterial}
      />
      <SearchPickerModal
        visible={picker === 'brand'} title="ब्रांड चुनें (Select Brand)" rows={brandRows} emptyText="अभी कोई ब्रांड नहीं है (No brands yet)."
        onClose={() => setPicker(null)} onPick={selectBrand}
        addLabel={ADD_BRAND_LABEL} onAdd={(name) => { setNewName(name); setPicker('newBrand'); }}
      />
      {picker === 'newBrand' ? (
        <NewBrandModal initialName={newName} rows={brandRows} bottom={insets.bottom}
          onCreate={addBrand} onSelect={selectBrand} onClose={() => setPicker(null)} />
      ) : null}
      <SearchPickerModal
        visible={picker === 'mesh'} title="मेश / प्रोडक्ट टाइप (Mesh / Product Type)" emptyText=""
        rows={meshTypes.map((t) => ({ ...t, id: t.code }))}
        onClose={() => setPicker(null)} onPick={(t) => { change(pickMeshType(header, t)); setPicker(null); }}
      />
      {picker === 'newMaterial' ? (
        <NewMaterialModal
          initialName={newName} rows={materialRows} categories={masters.categories || []} bottom={insets.bottom}
          onCreate={addMaterial} onSelect={selectMaterial} onClose={() => setPicker(null)}
        />
      ) : null}

      {dateOpen ? (
        <DatePickerModal value={header.productionDate} onClose={() => setDateOpen(false)}
          onPick={(productionDate) => { change({ productionDate }); setDateOpen(false); }} />
      ) : null}

      <Modal visible={Boolean(reasonFor)} transparent animationType="fade" onRequestClose={() => setReasonFor(null)}>
        <View style={styles.overlay}>
          <View style={styles.sheet}>
            <Text style={styles.material}>सुधार का कारण (Reason)</Text>
            <TextInput style={[styles.input, styles.value]} value={reason} onChangeText={setReason} maxLength={500} autoFocus />
            <BigButton tone="green" label="सहेजें (Save)" onPress={confirmReason} />
            <BigButton tone="plain" label="रद्द करें (Cancel)" onPress={() => setReasonFor(null)} />
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

// Keeps its own text so storing the record on every key never moves the cursor.
function HeaderText({ value, onCommit, editable, maxLength }) {
  const [text, setText] = useState(value || '');
  return (
    <TextInput
      style={[styles.input, styles.value, !editable && styles.disabled]}
      value={text}
      editable={editable}
      maxLength={maxLength}
      onChangeText={(next) => { setText(next); onCommit(next); }}
    />
  );
}

const MATERIAL_SYNC = {
  pending: ['Pending Sync', theme.colors.warning],
  synced: ['Synced', theme.colors.success],
  failed: ['Failed', theme.colors.danger],
};

function MaterialSyncNote({ material, what = 'नया माल' }) {
  if (!material) return null;
  const [state, color] = MATERIAL_SYNC[material.status];
  const label = `${what} · ${state}`;
  return <Text style={[styles.meta, { color, fontWeight: '700' }]}>{label}{material.error ? ` — ${material.error}` : ''}</Text>;
}

function IngredientModal({ line, onChange, onPickMaterial, onAddMaterial, onSave, onClose, bottom }) {
  return (
    <Modal visible={Boolean(line)} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        {line ? (
          <ScrollView style={styles.sheetScroll} contentContainerStyle={[styles.sheet, { paddingBottom: theme.spacing.lg + bottom }]} keyboardShouldPersistTaps="handled">
            <Text style={styles.label}>कच्चा माल (Raw Material)</Text>
            <TouchableOpacity style={styles.input} onPress={onPickMaterial}>
              <Text style={line.rawMaterialName ? styles.value : styles.placeholder}>{line.rawMaterialName || 'माल चुनें (Select)'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.action} onPress={onAddMaterial}>
              <Text style={styles.actionText}>{ADD_MATERIAL_LABEL}</Text>
            </TouchableOpacity>
            <View style={styles.pair}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>बोरी का वजन (kg)</Text>
                <TextInput style={[styles.input, styles.number]} keyboardType="decimal-pad" value={line.bagWeightKg} onChangeText={(bagWeightKg) => onChange({ bagWeightKg })} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>बोरियां (Bags)</Text>
                <TextInput style={[styles.input, styles.number]} keyboardType="number-pad" value={line.bags} onChangeText={(bags) => onChange({ bags })} />
              </View>
            </View>
            <View style={styles.total}>
              <Text style={styles.label}>कुल वजन (Total)</Text>
              <Text style={styles.totalValue}>{formatKg(ingredientError(line) ? 0 : ingredientKg(line))} kg</Text>
            </View>
            <View style={styles.pair}>
              {['Opened', 'Pending'].map((state) => (
                <TouchableOpacity key={state} style={[styles.toggle, line.openingStatus === state && (state === 'Opened' ? styles.toggleOpened : styles.togglePending)]}
                  onPress={() => onChange({ openingStatus: state })}>
                  <Text style={styles.value}>{state === 'Opened' ? 'खोला (Opened)' : 'बाकी (Pending)'}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={styles.label}>टिप्पणी (Remarks, optional)</Text>
            <TextInput style={[styles.input, styles.value]} value={line.remarks} maxLength={500} onChangeText={(remarks) => onChange({ remarks })} />
            {line.isNew ? <BigButton tone="green" label="सहेजें और अगला (Save & Add Next)" onPress={() => onSave(true)} /> : null}
            <BigButton label="सहेजें (Save)" onPress={() => onSave(false)} />
            <BigButton tone="plain" label="रद्द करें (Cancel)" onPress={onClose} />
          </ScrollView>
        ) : null}
      </View>
    </Modal>
  );
}

function Summary({ label, value }) {
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <Text style={styles.summaryValue}>{value}</Text>
      <Text style={styles.summaryLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: theme.colors.background },
  card: { backgroundColor: theme.colors.surface, borderRadius: theme.borderRadius.lg, borderWidth: 1, borderColor: theme.colors.surfaceBorder, padding: theme.spacing.lg, marginTop: theme.spacing.sm, marginBottom: theme.spacing.sm, gap: 6 },
  line: { borderLeftWidth: 5 },
  opened: { borderLeftColor: theme.colors.success },
  pending: { borderLeftColor: theme.colors.warning },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  material: { flex: 1, fontSize: 16, fontWeight: '800', color: theme.colors.textPrimary },
  quantity: { fontSize: 15, fontWeight: '700', color: theme.colors.textPrimary },
  meta: { fontSize: 11, color: theme.colors.textSecondary },
  actions: { flexDirection: 'row', gap: 20, marginTop: 4 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 6 },
  actionText: { fontWeight: '700', color: theme.colors.primaryDark },
  label: { fontSize: 12, fontWeight: '700', color: theme.colors.textSecondary },
  input: { borderWidth: 1, borderColor: theme.colors.surfaceBorder, borderRadius: theme.borderRadius.md, paddingHorizontal: 12, paddingVertical: 12, backgroundColor: theme.colors.surface },
  disabled: { backgroundColor: theme.colors.surfaceVariant },
  value: { fontSize: 15, fontWeight: '600', color: theme.colors.textPrimary },
  readonly: { fontSize: 15, fontWeight: '600', color: theme.colors.textPrimary, paddingVertical: 4 },
  placeholder: { fontSize: 15, color: theme.colors.textMuted },
  number: { fontSize: 24, fontWeight: '800', color: theme.colors.textPrimary, textAlign: 'center' },
  error: { color: theme.colors.danger, fontSize: 12, fontWeight: '600', marginVertical: 6 },
  summary: { flexDirection: 'row', backgroundColor: theme.colors.kpiGreen, borderRadius: theme.borderRadius.lg, padding: theme.spacing.lg, marginBottom: theme.spacing.md },
  summaryValue: { color: '#FFF', fontSize: 22, fontWeight: '900' },
  summaryLabel: { color: '#FFF', fontSize: 11, fontWeight: '700', marginTop: 2 },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheetScroll: { flexGrow: 0, maxHeight: '92%' },
  sheet: { backgroundColor: theme.colors.surface, borderTopLeftRadius: theme.borderRadius.xl, borderTopRightRadius: theme.borderRadius.xl, padding: theme.spacing.lg, gap: theme.spacing.sm },
  pair: { flexDirection: 'row', gap: theme.spacing.md },
  total: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: theme.colors.successLight, borderRadius: theme.borderRadius.md, padding: theme.spacing.md },
  totalValue: { fontSize: 22, fontWeight: '900', color: theme.colors.successDark },
  toggle: { flex: 1, borderWidth: 2, borderColor: theme.colors.surfaceBorder, borderRadius: theme.borderRadius.md, paddingVertical: 12, alignItems: 'center' },
  toggleOpened: { borderColor: theme.colors.success, backgroundColor: theme.colors.successLight },
  togglePending: { borderColor: theme.colors.warning, backgroundColor: theme.colors.warningLight },
});
