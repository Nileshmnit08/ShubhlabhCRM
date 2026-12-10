import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlaskConical, RefreshCw, AlertCircle, PlugZap, Save, Printer, FileDown, History, ChevronDown, ChevronRight, Pencil, Trash2, Plus } from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  COST_FIELDS, computeCosting, suggestRate, buildRatePayload, formatRupee, formatQty, isNotInstalled,
  applyOpeningFilters, costingStatus, buildWorkingLines, savedLine, openingLine, lineAdjustment, isManualQuantity, lineError,
  needsReason, buildLinePayload,
} from '../lib/compositionCosting';
import { EditLineDialog, DeleteLineDialog } from '../components/CostingLineDialog';
import { buildCostingPdf } from '../lib/compositionReport';
import CompositionBrands from '../components/CompositionBrands';

/**
 * SL-COMPOSITION-OPENING-COSTING-02: manufacturing cost of one composition batch (admin only).
 *
 * The costing starts from the opening saved by LabourHisaab. Management may add, edit and remove
 * lines in the costing copy (CRM-COMPOSITION-COSTING-RAW-MATERIAL-CRUD-01); the opening itself is
 * never written here. Saving goes through co_save_costing_lines, which recomputes every amount,
 * stores a new revision and logs the differences.
 */

const th = { padding: '0.55rem 0.7rem', textAlign: 'left', fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap' };
const td = { padding: '0.55rem 0.7rem', fontSize: '0.88rem', borderBottom: '1px solid var(--border)', verticalAlign: 'top' };
const num = { ...td, textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' };
const field = { width: '100%', padding: '0.5rem 0.65rem', border: '1px solid var(--border)', borderRadius: 8, background: 'var(--bg-surface)', color: 'var(--text-primary)' };
// The formulation table has many columns: tighter cells, and the material name stays in view.
const lth = { ...th, padding: '0.5rem 0.4rem', whiteSpace: 'normal' };
const ltd = { ...td, padding: '0.55rem 0.4rem' };
const lnum = { ...num, padding: '0.55rem 0.4rem' };
const pinned = { position: 'sticky', left: 0, background: 'var(--bg-surface)', zIndex: 1, minWidth: 96 };
const panel = { padding: '1.1rem', marginBottom: '1rem' };
const h2 = { fontSize: '1.05rem', fontWeight: 600, marginBottom: '0.75rem' };

const PAGE_LIMIT = 200;
const NO_FILTERS = { customerText: '', customerId: '', brandId: '', meshType: '', grade: '', dateFrom: '', dateTo: '', batch: '' };
const GRADE_NAMES = { LOW: 'Low', MEDIUM: 'Medium', HIGH: 'High' };
const emptyCosts = () => Object.fromEntries(COST_FIELDS.map((f) => [f.key, '0']));
const showDate = (ymd) => (ymd ? ymd.split('-').reverse().join('-') : '—');
const showStamp = (iso) => (iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) : '—');
const must = ({ data, error }) => { if (error) throw error; return data; };

export default function CompositionCosting() {
  const [state, setState] = useState('loading'); // loading | ready | not_installed | error
  const [errorText, setErrorText] = useState('');
  const [openings, setOpenings] = useState(null); // null while searching
  const [filters, setFilters] = useState(NO_FILTERS);
  const [customers, setCustomers] = useState([]);
  const [brands, setBrands] = useState(null); // null until proposal 270 is applied
  const [meshTypes, setMeshTypes] = useState([]);
  const [openingId, setOpeningId] = useState(null);
  const [batch, setBatch] = useState(null); // { status, opening, history, audit, prices, lookups }
  const [work, setWork] = useState({ lines: [], removed: [], notCarried: [] }); // the costing formulation being edited
  const [reason, setReason] = useState('');
  const [dialog, setDialog] = useState(null); // { type: 'edit' | 'delete', line }
  const [costs, setCosts] = useState(emptyCosts);
  const [viewing, setViewing] = useState(null); // a saved costing revision, read-only
  const [dirty, setDirty] = useState(false);
  const [showCosts, setShowCosts] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);
  const requestId = useRef(null);
  const loadSeq = useRef(0);
  const searchSeq = useRef(0);

  const loadBrands = useCallback(async () => {
    const [list, types] = await Promise.all([
      supabase.from('brands').select('id, name, description, active, created_by_name, created_at').order('name').limit(1000),
      supabase.from('composition_mesh_types').select('code, name, has_grade, sort_order, composition_mesh_grades(code, name, sort_order)').order('sort_order'),
    ]);
    if (isNotInstalled(list.error)) { setBrands(null); setMeshTypes([]); return; }
    setBrands(must(list) || []);
    setMeshTypes(must(types) || []);
  }, []);

  const loadCustomers = useCallback(async () => {
    setState('loading');
    try {
      // The API returns at most 1,000 rows per request.
      const list = [];
      for (let from = 0; ; from += 1000) {
        const rows = must(await supabase.from('crm_parties').select('id, display_name, city').order('display_name').order('id').range(from, from + 999)) || [];
        list.push(...rows);
        if (rows.length < 1000) break;
      }
      must(await supabase.from('composition_openings').select('id').limit(1));
      await loadBrands();
      setCustomers(list);
      setState('ready');
    } catch (e) {
      if (isNotInstalled(e)) setState('not_installed');
      else { setErrorText(e?.message || 'Unknown error'); setState('error'); }
    }
  }, [loadBrands]);

  useEffect(() => { loadCustomers(); }, [loadCustomers]);

  const customerLabel = (c) => (c.city ? `${c.display_name} — ${c.city}` : c.display_name);
  const customerByLabel = useMemo(() => new Map(customers.map((c) => [customerLabel(c), c.id])), [customers]);

  const unknownCustomer = Boolean(filters.customerText.trim()) && !filters.customerId;
  const gradedType = meshTypes.find((t) => t.code === filters.meshType && t.has_grade);
  const grades = [...(gradedType?.composition_mesh_grades || [])].sort((a, b) => a.sort_order - b.sort_order);

  const loadOpenings = useCallback(async () => {
    const seq = ++searchSeq.current;
    // A half-typed customer name must not show every customer's records as theirs.
    if (unknownCustomer) { setOpenings([]); return; }
    setOpenings(null);
    try {
      const query = supabase.from('composition_openings').select('*, composition_costings(revision_no, opening_revision)').neq('status', 'Discarded');
      const rows = must(await applyOpeningFilters(query, filters, meshTypes)
        .order('production_date', { ascending: false }).order('created_at', { ascending: false }).limit(PAGE_LIMIT));
      if (seq === searchSeq.current) setOpenings(rows || []);
    } catch (e) {
      if (seq === searchSeq.current) { setOpenings([]); setNotice({ kind: 'error', text: `Could not load production records: ${e.message}` }); }
    }
  }, [filters, meshTypes, unknownCustomer]);

  useEffect(() => { if (state === 'ready') loadOpenings(); }, [state, loadOpenings]);

  const resetWork = () => { setWork({ lines: [], removed: [], notCarried: [] }); setReason(''); setDialog(null); setCosts(emptyCosts()); setViewing(null); setDirty(false); };
  const clearBatch = () => { loadSeq.current += 1; setOpeningId(null); setBatch(null); resetWork(); };
  const mayDiscard = () => !dirty || window.confirm('Discard the unsaved costing changes?');

  const setFilter = (patch) => { if (!mayDiscard()) return; setFilters((f) => ({ ...f, ...patch })); setNotice(null); clearBatch(); };
  const chooseCustomer = (text) => setFilter({ customerText: text, customerId: customerByLabel.get(text) || '' });

  // Price Master quotes for one material, on or before the production date.
  const priceQuery = (materialId, date) => supabase.from('raw_material_price_entries').select('*').eq('raw_material_id', materialId)
    .lte('entry_date', date).order('entry_date', { ascending: false }).order('created_at', { ascending: false }).limit(100);

  const openBatch = useCallback(async (id, { keepNotice = false } = {}) => {
    const seq = ++loadSeq.current;
    setOpeningId(id); setBatch({ status: 'loading' }); resetWork();
    if (!keepNotice) setNotice(null);
    requestId.current = null;
    try {
      const opening = must(await supabase.from('composition_openings')
        .select('*, composition_opening_ingredients(*)').eq('id', id).single());
      const openingRows = [...(opening.composition_opening_ingredients || [])].sort((a, b) => a.line_no - b.line_no);
      const history = await supabase.from('composition_costings').select('*, composition_costing_ingredients(*)').eq('opening_id', id).order('revision_no', { ascending: false });
      const saved = must(history) || [];
      const latest = saved[0];
      const next = buildWorkingLines(openingRows, latest);
      const materialIds = [...new Set(next.lines.map((l) => l.materialId))];
      const [adjustments, materials, audit, prices, units, priceTypes, brokers] = await Promise.all([
        supabase.from('composition_costing_audit').select('id, revision_no, action, original, old_value, new_value, reason, actor_name, at').eq('opening_id', id).order('id', { ascending: false }),
        supabase.from('raw_materials').select('id, name_en, code, active').order('name_en').limit(1000),
        supabase.from('composition_opening_audit').select('revision, action, reason, actor_name, at, old_value, new_value').eq('opening_id', id).order('at', { ascending: false }),
        // Per material, so one heavily quoted material cannot push another's quotes out.
        Promise.all(materialIds.map((m) => priceQuery(m, opening.production_date)))
          .then((results) => ({ data: results.flatMap((r) => r.data || []), error: results.find((r) => r.error)?.error || null })),
        supabase.from('rm_units').select('id, unit_name'),
        supabase.from('rm_price_types').select('id, type_name'),
        supabase.from('brokers').select('id, broker_name'),
      ]);
      // Without proposal 271 the page works as before: rates only.
      const canAdjust = !isNotInstalled(adjustments.error);
      // A price lookup failure only removes suggestions; rates can still be typed.
      const lookups = {
        units: Object.fromEntries((units.data || []).map((u) => [u.id, u.unit_name])),
        priceTypes: Object.fromEntries((priceTypes.data || []).map((p) => [p.id, p.type_name])),
        brokers: Object.fromEntries((brokers.data || []).map((b) => [b.id, b.broker_name])),
      };
      // A saved rate is reused as it was; the price master only suggests.
      next.lines = next.lines.map((l) => ({ ...l, suggestion: suggestRate(prices.data || [], l.materialId, opening.production_date, lookups) }));
      if (seq !== loadSeq.current) return;
      setBatch({
        status: 'ready', opening, openingRows, history: saved, audit: must(audit) || [], lookups, canAdjust,
        adjustments: canAdjust ? must(adjustments) || [] : [],
        materials: (must(materials) || []).filter((m) => m.active !== false),
        priceError: prices.error?.message || null,
      });
      setWork(canAdjust ? next : { ...next, notCarried: [] });
      if (latest) setCosts(Object.fromEntries(COST_FIELDS.map((f) => [f.key, String(Number(latest[f.column]))])));
    } catch (e) {
      if (seq === loadSeq.current) setBatch({ status: 'error', message: e?.message || String(e) });
    }
  }, []);

  const ready = batch?.status === 'ready';
  const lines = useMemo(() => {
    if (viewing) {
      return [...viewing.composition_costing_ingredients].sort((a, b) => a.line_no - b.line_no).map((c) => ({
        ...savedLine(c), id: c.id,
        source: c.rate_source === 'Price Master' ? `Price Master ${showDate(c.rate_effective_date)} · ${c.rate_source_note || ''}` : 'Manual',
      }));
    }
    return work.lines.map((l) => ({ ...l, id: l.key }));
  }, [viewing, work]);
  const totalBags = lines.reduce((sum, l) => sum + (Number(l.bags) || 0), 0);
  const removedLines = viewing ? (viewing.removed_lines || []).map((r) => openingLine({ ...r, id: r.opening_ingredient_id })) : work.removed;

  const shownCosts = viewing ? Object.fromEntries(COST_FIELDS.map((f) => [f.key, String(Number(viewing[f.column]))])) : costs;
  const totals = useMemo(() => computeCosting(lines, shownCosts), [lines, shownCosts]);
  const header = viewing || (ready ? batch.opening : null);
  const submitted = ready && batch.opening.status === 'Submitted';
  const latest = ready ? batch.history[0] : null;
  const openingChanged = latest && latest.opening_revision !== batch.opening.revision;
  const editable = ready && submitted && !viewing && batch.canAdjust;
  // Compared with what the database compares with: the last revision, else the opening.
  const reasonNeeded = editable && needsReason(work.lines, latest ? latest.composition_costing_ingredients.map(savedLine) : batch.openingRows.map(openingLine));
  const canSave = submitted && !viewing && totals.costPerKg !== null && !saving && (dirty || !latest || openingChanged)
    && (!reasonNeeded || reason.trim() !== '');
  const suggestions = ready && !viewing ? lines.filter((l) => l.suggestion && String(l.rate) !== String(l.suggestion.ratePerKg)) : [];

  const edit = (fn) => { fn(); setDirty(true); setNotice(null); requestId.current = null; };
  const setRate = (id, value) => edit(() => setWork((w) => ({ ...w, lines: w.lines.map((l) => (l.key === id ? { ...l, rate: value } : l)) })));

  const loadSuggestion = async (materialId) => {
    const { data } = await priceQuery(materialId, batch.opening.production_date);
    return suggestRate(data || [], materialId, batch.opening.production_date, batch.lookups);
  };
  const addLine = () => setDialog({
    type: 'edit',
    line: { key: crypto.randomUUID(), openingIngredientId: null, materialId: '', name: '', bags: '', bagWeightKg: '', quantityKg: '', rate: '', remarks: '', original: null },
  });
  const applyLine = (next) => edit(() => {
    setWork((w) => ({
      ...w,
      lines: w.lines.some((l) => l.key === next.key) ? w.lines.map((l) => (l.key === next.key ? next : l)) : [...w.lines, next],
    }));
    setDialog(null);
  });
  const deleteLine = (line) => edit(() => {
    setWork((w) => ({
      ...w,
      lines: w.lines.filter((l) => l.key !== line.key),
      removed: line.openingIngredientId ? [...w.removed, openingLine(batch.openingRows.find((r) => r.id === line.openingIngredientId))] : w.removed,
    }));
    setDialog(null);
  });
  const restoreLine = (removed) => edit(() => {
    const order = new Map(batch.openingRows.map((r, i) => [r.id, i]));
    setWork((w) => ({
      ...w,
      lines: [...w.lines, removed].sort((a, b) => (order.get(a.openingIngredientId) ?? Infinity) - (order.get(b.openingIngredientId) ?? Infinity)),
      removed: w.removed.filter((r) => r.key !== removed.key),
    }));
  });

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    setNotice(null);
    // The same id is re-sent if the reply was lost, so one click can never create two revisions.
    if (!requestId.current) requestId.current = crypto.randomUUID();
    try {
      const target = { p_request_id: requestId.current, p_opening_id: batch.opening.id, p_opening_revision: batch.opening.revision };
      const p_costs = Object.fromEntries(COST_FIELDS.map((f) => [f.key, String(costs[f.key] || '0').trim()]));
      must(await (batch.canAdjust
        ? supabase.rpc('co_save_costing_lines', {
          ...target, p_base_revision_no: latest?.revision_no || 0, p_lines: buildLinePayload(work.lines), p_costs,
          p_reason: reason.trim() || null,
        })
        : supabase.rpc('co_save_costing', {
          ...target, p_costs,
          p_rates: buildRatePayload(batch.openingRows, Object.fromEntries(work.lines.map((l) => [l.key, { value: l.rate, suggestion: l.suggestion }]))),
        })));
      setNotice({ kind: 'success', text: 'Costing saved as a new revision.' });
      await openBatch(batch.opening.id, { keepNotice: true });
      loadOpenings(); // the costing status column changed
    } catch (e) {
      setNotice({ kind: 'error', text: `Not saved: ${e?.message || e}` });
    } finally {
      setSaving(false);
    }
  };

  const flags = (l) => {
    const kind = lineAdjustment(l);
    return [kind === 'Added' && 'Added', kind === 'Edited' && 'Adjusted', !lineError(l) && isManualQuantity(l) && 'Manual qty'].filter(Boolean);
  };

  const report = () => {
    const saved = viewing || (!dirty && !openingChanged ? latest : null);
    return buildCostingPdf({
      savedLabel: saved ? `Saved revision ${saved.revision_no} · ${saved.created_by_name} · ${showStamp(saved.created_at)}` : 'UNSAVED WORKING COPY',
      customerName: header.customer_name,
      productionDate: showDate(header.production_date),
      batchRef: header.batch_ref,
      supervisorName: header.supervisor_name,
      brandName: header.brand_name,
      meshTypeName: header.mesh_type_name,
      grade: GRADE_NAMES[header.molasses_grade] || header.molasses_grade,
      totalBags,
      lines: lines.map((l, i) => ({
        ...l, amount: totals.rows[i].amount,
        name: [l.name, flags(l).length ? `(${flags(l).join(', ')})` : ''].filter(Boolean).join(' '),
      })),
      removed: removedLines.map((l) => `${l.name} ${formatQty(l.quantityKg)} kg`),
      costs: shownCosts,
      totals,
    });
  };
  const exportPdf = () => report().save(`composition-costing-${header.batch_ref.replace(/[^\w-]+/g, '_')}-${header.production_date}.pdf`);
  const print = () => {
    const doc = report();
    doc.autoPrint();
    window.open(doc.output('bloburl'), '_blank');
  };

  const title = (
    <div className="page-header" style={{ marginBottom: '1.25rem' }}>
      <div>
        <h1 style={{ fontSize: '1.75rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <FlaskConical size={26} /> Composition Costing
        </h1>
        <p className="text-secondary" style={{ fontSize: '0.95rem' }}>
          Cost the material actually opened for a customer&apos;s batch, as recorded in the LabourHisaab app.
        </p>
      </div>
    </div>
  );

  if (state !== 'ready') {
    return (
      <div className="animate-fade-in">
        {title}
        <div className="glass-panel" style={{ ...panel, textAlign: 'center', padding: '2.5rem' }}>
          {state === 'loading' && <p><RefreshCw size={20} /> Loading…</p>}
          {state === 'not_installed' && <p><PlugZap size={20} /> Composition tables are not installed yet. Apply proposal 267 in Supabase, then reload.</p>}
          {state === 'error' && (
            <>
              <p className="text-danger"><AlertCircle size={20} /> {errorText}</p>
              <button className="btn btn-secondary" style={{ marginTop: '1rem' }} onClick={loadCustomers}>Try again</button>
            </>
          )}
        </div>
      </div>
    );
  }

  const summary = header && [
    ['Customer', header.customer_name], ['Brand', header.brand_name || '—'], ['Mesh / type', header.mesh_type_name || '—'],
    ...(header.molasses_grade ? [['Molasses grade', GRADE_NAMES[header.molasses_grade] || header.molasses_grade]] : []),
    ['Production date', showDate(header.production_date)], ['Batch', header.batch_ref],
    ['Supervisor', header.supervisor_name], ['Ingredients', lines.length], ['Total bags', totalBags],
    ['Total quantity', `${formatQty(totals.totalKg)} kg`],
  ];
  const money = header && [
    ['Raw material cost', formatRupee(totals.rawMaterialCost)], ['Raw material cost / kg', formatRupee(totals.rawCostPerKg)],
    ['Additional costs', formatRupee(totals.additionalCost)], ['Total manufacturing cost', formatRupee(totals.totalCost)],
  ];

  return (
    <div className="animate-fade-in">
      {title}

      {notice && (
        <div role="status" className="glass-panel" style={{ ...panel, color: notice.kind === 'error' ? 'var(--danger, #D92D20)' : 'var(--success, #168A45)', fontWeight: 600 }}>
          {notice.text}
        </div>
      )}

      <div className="glass-panel" style={panel}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <h2 style={h2}>1. Find production records</h2>
          <button className="btn btn-secondary" onClick={() => setFilter(NO_FILTERS)}>Clear filters</button>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem', fontSize: '0.8rem' }}>
          <label>Customer
            <input style={field} list="composition-customers" value={filters.customerText} placeholder="All customers"
              aria-label="Customer" onChange={(e) => chooseCustomer(e.target.value)} />
          </label>
          <datalist id="composition-customers">
            {customers.map((c) => <option key={c.id} value={customerLabel(c)} />)}
          </datalist>
          {brands && (
            <>
              <label>Brand
                <select style={field} aria-label="Brand" value={filters.brandId} onChange={(e) => setFilter({ brandId: e.target.value })}>
                  <option value="">All brands</option>
                  {brands.map((b) => <option key={b.id} value={b.id}>{b.name}{b.active ? '' : ' (inactive)'}</option>)}
                </select>
              </label>
              <label>Mesh / product type
                <select style={field} aria-label="Mesh type" value={filters.meshType} onChange={(e) => setFilter({ meshType: e.target.value, grade: '' })}>
                  <option value="">All types</option>
                  {meshTypes.map((m) => <option key={m.code} value={m.code}>{m.name}</option>)}
                </select>
              </label>
              {gradedType && (
                <label>Molasses grade
                  <select style={field} aria-label="Molasses grade" value={filters.grade} onChange={(e) => setFilter({ grade: e.target.value })}>
                    <option value="">All grades</option>
                    {grades.map((g) => <option key={g.code} value={g.code}>{g.name}</option>)}
                  </select>
                </label>
              )}
            </>
          )}
          <label>Produced from
            <input style={field} type="date" aria-label="Produced from" value={filters.dateFrom} onChange={(e) => setFilter({ dateFrom: e.target.value })} />
          </label>
          <label>Produced to
            <input style={field} type="date" aria-label="Produced to" value={filters.dateTo} onChange={(e) => setFilter({ dateTo: e.target.value })} />
          </label>
          <label>Batch
            <input style={field} aria-label="Batch" value={filters.batch} onChange={(e) => setFilter({ batch: e.target.value })} />
          </label>
        </div>
        {!brands && <p className="text-secondary" style={{ marginTop: 8 }}>Brand, mesh type and grade filters appear after proposal 270 is applied in Supabase.</p>}
        {unknownCustomer && <p className="text-secondary" style={{ marginTop: 8 }}>Choose a customer from the list, or clear the field to see all customers.</p>}
      </div>

      <div className="glass-panel" style={panel}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={h2}>2. Production records{openings?.length ? ` (${openings.length})` : ''}</h2>
          <button className="btn btn-secondary" onClick={() => { if (!mayDiscard()) return; clearBatch(); loadOpenings(); }}><RefreshCw size={14} /> Refresh</button>
        </div>
        {openings === null ? <p className="text-secondary">Loading…</p> : openings.length === 0 ? (
          <p className="text-secondary">No composition openings match.</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>{['Customer', 'Brand', 'Mesh / type', 'Grade', 'Production date', 'Batch', 'Supervisor', 'Ingredients', 'Total (kg)', 'Opening', 'Costing', ''].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
              <tbody>
                {openings.map((o) => (
                  <tr key={o.id} style={{ background: o.id === openingId ? 'rgba(22,138,69,0.08)' : undefined }}>
                    <td style={td}>{o.customer_name}</td>
                    <td style={td}>{o.brand_name || '—'}</td>
                    <td style={td}>{o.mesh_type_name || '—'}</td>
                    <td style={td}>{GRADE_NAMES[o.molasses_grade] || o.molasses_grade || '—'}</td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>{showDate(o.production_date)}</td>
                    <td style={td}>{o.batch_ref}</td>
                    <td style={td}>{o.supervisor_name}</td>
                    <td style={num}>{o.ingredient_count}</td>
                    <td style={num}>{formatQty(o.total_quantity_kg)}</td>
                    <td style={{ ...td, fontWeight: 600, color: o.status === 'Submitted' ? 'var(--success, #168A45)' : 'var(--warning, #B54708)' }}>{o.status}</td>
                    <td style={td}>{costingStatus(o)}</td>
                    <td style={td}>
                      {o.status === 'Submitted'
                        ? <button className="btn btn-secondary" onClick={() => { if (mayDiscard()) openBatch(o.id); }}>Select</button>
                        : <span className="text-secondary">Not submitted yet</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {openings?.length === PAGE_LIMIT && <p className="text-secondary" style={{ marginTop: 8 }}>Showing the newest {PAGE_LIMIT}. Narrow the filters to see older records.</p>}
      </div>

      {batch?.status === 'loading' && <div className="glass-panel" style={panel}>Loading formulation…</div>}
      {batch?.status === 'error' && (
        <div className="glass-panel" style={panel}>
          <p className="text-danger">{batch.message}</p>
          <button className="btn btn-secondary" onClick={() => openBatch(openingId)}>Try again</button>
        </div>
      )}

      {header && (
        <>
          {viewing && (
            <div className="glass-panel" style={panel}>
              Viewing saved revision {viewing.revision_no} (read-only).{' '}
              <button className="btn btn-secondary" onClick={() => setViewing(null)}>Back to working copy</button>
            </div>
          )}
          {!viewing && openingChanged && (
            <div className="glass-panel" style={{ ...panel, color: 'var(--warning, #B54708)', fontWeight: 600 }}>
              The opening record was corrected after revision {latest.revision_no}. The quantities below are the corrected ones; check the rates and save a new revision.
            </div>
          )}

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', alignItems: 'flex-start' }}>
            <div className="glass-panel" style={{ ...panel, flex: '3 1 560px', minWidth: 0 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <h2 style={h2}>3. Raw material cost</h2>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {suggestions.length > 0 && (
                    <button className="btn btn-secondary" onClick={() => suggestions.forEach((l) => setRate(l.id, String(l.suggestion.ratePerKg)))}>
                      Use all suggested rates
                    </button>
                  )}
                  {editable && <button className="btn btn-primary" onClick={addLine}><Plus size={15} /> Add Raw Material</button>}
                </div>
              </div>
              {ready && !batch.canAdjust && <p className="text-secondary">Adding, editing and deleting raw materials needs proposal 271 in Supabase.</p>}
              {!viewing && work.notCarried.length > 0 && (
                <p style={{ color: 'var(--warning, #B54708)', fontWeight: 600 }}>
                  The opening was corrected after your adjustment of {work.notCarried.join(', ')}. The corrected quantity is shown; adjust it again if needed.
                </p>
              )}
              {batch.priceError && <p className="text-secondary">Suggested rates are unavailable: {batch.priceError}</p>}
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead><tr>{['Raw Material', 'Bags', 'Bag Weight', 'Opened (kg)', 'Costing Qty (kg)', 'Rate/kg', 'Amount', ...(editable ? ['Actions'] : [])].map((h, i) => <th key={h} style={i ? lth : { ...lth, ...pinned }}>{h}</th>)}</tr></thead>
                  <tbody>
                    {lines.map((l, i) => (
                      <tr key={l.id}>
                        <td style={{ ...ltd, ...pinned }}>
                          {l.name}
                          {flags(l).map((f) => <span key={f} style={{ marginLeft: 6, fontSize: '0.7rem', fontWeight: 700, color: 'var(--warning, #B54708)' }}>{f}</span>)}
                          {l.original && lineAdjustment(l) === 'Edited' && (
                            <div className="text-secondary" style={{ fontSize: '0.74rem' }}>Opened: {l.original.name} {l.original.bags} × {formatQty(l.original.bagWeightKg)} kg</div>
                          )}
                          {l.remarks && <div className="text-secondary" style={{ fontSize: '0.74rem' }}>{l.remarks}</div>}
                        </td>
                        <td style={lnum}>{l.bags}</td>
                        <td style={lnum}>{formatQty(l.bagWeightKg)}</td>
                        <td style={lnum}>{l.original ? formatQty(l.original.quantityKg) : '—'}</td>
                        <td style={lnum}>{formatQty(l.quantityKg)}</td>
                        <td style={{ ...ltd, minWidth: 132 }}>
                          {viewing ? <div style={{ textAlign: 'right' }}>{l.rate}</div> : (
                            <input style={{ ...field, textAlign: 'right', borderColor: totals.rows[i].invalid ? 'var(--danger, #D92D20)' : 'var(--border)' }}
                              inputMode="decimal" aria-label={`Rate per kg for ${l.name}`} value={l.rate} onChange={(e) => setRate(l.id, e.target.value)} />
                          )}
                          <div className="text-secondary" style={{ fontSize: '0.74rem', marginTop: 3 }}>
                            {viewing ? l.source : l.suggestion ? (
                              <>
                                Suggested ₹{l.suggestion.ratePerKg} ({showDate(l.suggestion.effectiveDate)}) · {l.suggestion.note}{' '}
                                {String(l.rate) !== String(l.suggestion.ratePerKg) && (
                                  <button type="button" onClick={() => setRate(l.id, String(l.suggestion.ratePerKg))}
                                    style={{ border: 0, background: 'none', color: 'var(--primary)', cursor: 'pointer', fontWeight: 700 }}>Use</button>
                                )}
                              </>
                            ) : 'No price on or before the production date. Enter manually.'}
                          </div>
                        </td>
                        <td style={lnum}>{formatRupee(totals.rows[i].amount)}</td>
                        {editable && (
                          <td style={{ ...ltd, whiteSpace: 'nowrap' }}>
                            <button type="button" className="btn btn-secondary" style={{ padding: '0.35rem' }} title="Edit" aria-label={`Edit ${l.name}`}
                              onClick={() => setDialog({ type: 'edit', line: l })}><Pencil size={15} /></button>{' '}
                            <button type="button" className="btn btn-secondary" style={{ padding: '0.35rem', color: 'var(--danger, #D92D20)' }} title="Delete" aria-label={`Delete ${l.name}`}
                              onClick={() => setDialog({ type: 'delete', line: l })}><Trash2 size={15} /></button>
                          </td>
                        )}
                      </tr>
                    ))}
                    <tr style={{ fontWeight: 700 }}>
                      <td style={{ ...ltd, ...pinned }}>Total</td>
                      <td style={lnum}>{totalBags}</td>
                      <td style={ltd} />
                      <td style={ltd} />
                      <td style={lnum}>{formatQty(totals.totalKg)}</td>
                      <td style={ltd} />
                      <td style={lnum}>{formatRupee(totals.rawMaterialCost)}</td>
                      {editable && <td style={ltd} />}
                    </tr>
                  </tbody>
                </table>
              </div>

              {removedLines.length > 0 && (
                <div style={{ marginTop: '0.75rem', fontSize: '0.84rem' }}>
                  <strong>Removed from this costing</strong> (still on the supervisor&apos;s record):
                  {removedLines.map((r) => (
                    <div key={r.key} style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 4 }}>
                      <span>{r.name}: {r.bags} × {formatQty(r.bagWeightKg)} = {formatQty(r.quantityKg)} kg</span>
                      {editable && <button type="button" className="btn btn-secondary" style={{ padding: '0.15rem 0.5rem' }} onClick={() => restoreLine(r)}>Restore</button>}
                    </div>
                  ))}
                </div>
              )}
              {reasonNeeded && (
                <label style={{ display: 'block', marginTop: '0.9rem', fontSize: '0.8rem' }}>
                  Reason for changing the raw materials (required)
                  <input style={field} aria-label="Reason" maxLength={500} value={reason}
                    onChange={(e) => { setReason(e.target.value); requestId.current = null; }} />
                </label>
              )}
              {viewing?.adjustment_reason && <p className="text-secondary" style={{ marginTop: 8, fontSize: '0.84rem' }}>Reason: {viewing.adjustment_reason}</p>}

              <button type="button" onClick={() => setShowCosts((v) => !v)} aria-expanded={showCosts}
                style={{ ...h2, display: 'flex', alignItems: 'center', gap: 6, marginTop: '1.25rem', border: 0, background: 'none', color: 'inherit', cursor: 'pointer', padding: 0 }}>
                {showCosts ? <ChevronDown size={18} /> : <ChevronRight size={18} />} 4. Additional manufacturing costs
              </button>
              {showCosts && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.75rem' }}>
                  {COST_FIELDS.map((f) => (
                    <label key={f.key} style={{ fontSize: '0.8rem' }}>
                      {f.label} (₹)
                      <input style={{ ...field, textAlign: 'right', borderColor: totals.invalidCosts.includes(f.key) ? 'var(--danger, #D92D20)' : 'var(--border)' }}
                        inputMode="decimal" disabled={Boolean(viewing)} value={shownCosts[f.key]}
                        onChange={(e) => edit(() => setCosts((c) => ({ ...c, [f.key]: e.target.value })))} />
                    </label>
                  ))}
                </div>
              )}
            </div>

            <div className="glass-panel" style={{ ...panel, flex: '1 1 280px' }}>
              <h2 style={h2}>Cost summary</h2>
              {summary.map(([label, value]) => (
                <div key={label} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: '0.85rem', padding: '0.2rem 0' }}>
                  <span className="text-secondary">{label}</span><span style={{ textAlign: 'right' }}>{value}</span>
                </div>
              ))}
              <hr style={{ border: 0, borderTop: '1px solid var(--border)', margin: '0.6rem 0' }} />
              {money.map(([label, value]) => (
                <div key={label} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '0.25rem 0', fontWeight: 600 }}>
                  <span className="text-secondary" style={{ fontWeight: 400 }}>{label}</span><span>{value}</span>
                </div>
              ))}
              <div style={{ marginTop: '0.75rem', padding: '0.8rem', borderRadius: 10, background: 'rgba(22,138,69,0.1)' }}>
                <div style={{ fontSize: '0.8rem' }}>Final manufacturing cost per kg</div>
                <div style={{ fontSize: '1.8rem', fontWeight: 700 }}>{formatRupee(totals.costPerKg)}</div>
              </div>
              {totals.missingRates > 0 && <p className="text-secondary" style={{ fontSize: '0.8rem', marginTop: 8 }}>Enter {totals.missingRates} more rate(s) to complete the totals.</p>}
              {!viewing && lines.some((l) => Number(l.rate) === 0 && l.rate !== '') && (
                <p style={{ fontSize: '0.8rem', marginTop: 8, color: 'var(--warning, #B54708)' }}>An ingredient has a ₹0 rate.</p>
              )}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: '1rem' }}>
                {!viewing && <button className="btn btn-primary" onClick={save} disabled={!canSave}><Save size={15} /> {saving ? 'Saving…' : 'Save Costing'}</button>}
                <button className="btn btn-secondary" onClick={print} disabled={totals.costPerKg === null}><Printer size={15} /> Print</button>
                <button className="btn btn-secondary" onClick={exportPdf} disabled={totals.costPerKg === null}><FileDown size={15} /> Export PDF</button>
              </div>
            </div>
          </div>

          <div className="glass-panel" style={panel}>
            <h2 style={{ ...h2, display: 'flex', alignItems: 'center', gap: 6 }}><History size={18} /> Costing history</h2>
            {batch.history.length === 0 ? <p className="text-secondary">No costing saved for this batch yet.</p> : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead><tr>{['Revision', 'Saved', 'By', 'Raw material', 'Total cost', 'Cost / kg', ''].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
                  <tbody>
                    {batch.history.map((c) => (
                      <tr key={c.id}>
                        <td style={td}>{c.revision_no}</td>
                        <td style={td}>{showStamp(c.created_at)}</td>
                        <td style={td}>{c.created_by_name}</td>
                        <td style={num}>{formatRupee(c.raw_material_cost)}</td>
                        <td style={num}>{formatRupee(c.total_cost)}</td>
                        <td style={num}>{formatRupee(c.total_cost_per_kg)}</td>
                        <td style={td}><button className="btn btn-secondary" onClick={() => setViewing(c)}>View</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {batch.canAdjust && (
            <details className="glass-panel" style={panel}>
              <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Costing adjustments ({batch.adjustments.length})</summary>
              {batch.adjustments.length === 0 ? <p className="text-secondary" style={{ marginTop: 8 }}>No raw material has been added, edited or deleted.</p> : (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 8 }}>
                    <thead><tr>{['Revision', 'Action', 'Opened by supervisor', 'Previous', 'Updated', 'By', 'When', 'Reason'].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
                    <tbody>
                      {batch.adjustments.map((a) => (
                        <tr key={a.id}>
                          <td style={td}>{a.revision_no}</td>
                          <td style={{ ...td, fontWeight: 600 }}>{a.action}</td>
                          <td style={td}>{lineText(a.original)}</td>
                          <td style={td}>{lineText(a.old_value)}</td>
                          <td style={td}>{lineText(a.new_value)}</td>
                          <td style={td}>{a.actor_name}</td>
                          <td style={td}>{showStamp(a.at)}</td>
                          <td style={td}>{a.reason || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </details>
          )}

          <details className="glass-panel" style={panel}>
            <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Opening record history ({batch.audit.length})</summary>
            {batch.audit.map((a) => (
              <details key={`${a.revision}-${a.at}`} style={{ marginTop: 8, fontSize: '0.85rem' }}>
                <summary style={{ cursor: 'pointer' }}>
                  Rev {a.revision} · {a.action} · {a.actor_name} · {showStamp(a.at)}{a.reason ? ` · Reason: ${a.reason}` : ''}
                </summary>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, marginTop: 6 }}>
                  <AuditValue label="Previous" value={a.old_value} />
                  <AuditValue label="New" value={a.new_value} />
                </div>
              </details>
            ))}
          </details>
        </>
      )}

      {brands && <CompositionBrands brands={brands} onChanged={loadBrands} />}

      {editable && dialog?.type === 'edit' && (
        <EditLineDialog line={dialog.line} materials={batch.materials} loadSuggestion={loadSuggestion} onCancel={() => setDialog(null)} onSave={applyLine} />
      )}
      {editable && dialog?.type === 'delete' && (
        <DeleteLineDialog name={dialog.line.name} onCancel={() => setDialog(null)} onConfirm={() => deleteLine(dialog.line)} />
      )}
    </div>
  );
}

// One side of a costing adjustment: material, bags × weight, quantity, rate and amount.
function lineText(v) {
  if (!v) return '—';
  return [`${v.raw_material_name}: ${v.bags} × ${formatQty(v.bag_weight_kg)} = ${formatQty(v.quantity_kg)} kg`,
    v.rate_per_kg === undefined ? null : `${formatRupee(v.rate_per_kg)}/kg = ${formatRupee(v.amount)}`].filter(Boolean).join(' · ');
}

function AuditValue({ label, value }) {
  return (
    <div style={{ flex: '1 1 240px' }}>
      <strong>{label}</strong>
      {!value ? <p className="text-secondary">—</p> : (
        <ul style={{ margin: '4px 0 0 18px' }}>
          <li>Batch {value.batch_ref} · {showDate(value.production_date)} · {value.status}</li>
          {value.brand_name && <li>{value.brand_name} · {[value.mesh_type, value.molasses_grade].filter(Boolean).join(' · ')}</li>}
          {(value.ingredients || []).map((i) => (
            <li key={i.id}>{i.raw_material_name}: {formatQty(i.bag_weight_kg)} kg × {i.bags} ({i.opening_status})</li>
          ))}
        </ul>
      )}
    </div>
  );
}
