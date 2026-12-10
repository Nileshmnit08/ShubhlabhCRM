import React, { useEffect, useRef, useState } from 'react';
import { autoQuantity, computeCosting, formatRupee, isManualQuantity, lineError } from '../lib/compositionCosting';

/**
 * CRM-COMPOSITION-COSTING-RAW-MATERIAL-CRUD-01: add / edit one costing line, or confirm removing it.
 * Changes only the working copy on screen; the database is written by Save Costing.
 */

const field = { width: '100%', padding: '0.5rem 0.65rem', border: '1px solid var(--border)', borderRadius: 8, background: 'var(--bg-surface)', color: 'var(--text-primary)' };
const label = { display: 'block', fontSize: '0.8rem', marginBottom: '0.65rem' };

function Overlay({ title, onClose, children }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div role="dialog" aria-modal="true" aria-label={title}
        style={{ background: 'var(--bg-surface)', borderRadius: 12, padding: '1.25rem', width: '100%', maxWidth: 480, maxHeight: '92vh', overflowY: 'auto', boxShadow: '0 20px 50px rgba(0,0,0,0.3)' }}>
        <h2 style={{ fontSize: '1.1rem', fontWeight: 600, marginBottom: '0.9rem' }}>{title}</h2>
        {children}
      </div>
    </div>
  );
}

export function DeleteLineDialog({ name, onCancel, onConfirm }) {
  return (
    <Overlay title="Delete raw material" onClose={onCancel}>
      <p>Are you sure you want to remove <strong>{name}</strong> from this composition costing?</p>
      <p className="text-secondary" style={{ fontSize: '0.8rem', marginTop: 6 }}>
        The supervisor&apos;s opening record and the Raw Material Master are not changed.
      </p>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: '1rem' }}>
        <button type="button" className="btn btn-secondary" onClick={onCancel} autoFocus>Cancel</button>
        <button type="button" className="btn btn-primary" style={{ background: 'var(--danger, #D92D20)', borderColor: 'transparent' }} onClick={onConfirm}>Delete Raw Material</button>
      </div>
    </Overlay>
  );
}

const materialLabel = (m) => (m.code ? `${m.name_en} (${m.code})` : m.name_en);

export function EditLineDialog({ line, materials, loadSuggestion, onCancel, onSave }) {
  const adding = !line.materialId;
  const current = materials.find((m) => m.id === line.materialId);
  const startText = current ? materialLabel(current) : line.name || '';
  const [form, setForm] = useState({ ...line, text: startText });
  const [error, setError] = useState('');
  const seq = useRef(0);

  const set = (patch) => { setForm((f) => ({ ...f, ...patch })); setError(''); };
  // Quantity follows bags × weight; it can then be overridden by hand.
  const setBags = (patch) => setForm((f) => {
    const next = { ...f, ...patch };
    setError('');
    return { ...next, quantityKg: autoQuantity(next.bags, next.bagWeightKg) };
  });

  const chooseMaterial = async (text) => {
    // The line keeps a material that is no longer in the active list as long as it is not changed.
    const match = materials.find((m) => materialLabel(m) === text);
    const materialId = match?.id || (text === startText ? line.materialId : '');
    const mine = ++seq.current;
    if (materialId === form.materialId) { set({ text }); return; }
    const back = materialId === line.materialId;
    // A rate belongs to a material: changing the material never keeps the old one.
    set({ text, materialId, name: match?.name_en || line.name, rate: back ? line.rate : '', suggestion: back ? line.suggestion : null });
    if (!materialId || back) return;
    const suggestion = await loadSuggestion(materialId);
    if (mine !== seq.current || !suggestion) return;
    setForm((f) => ({ ...f, suggestion, rate: f.rate === '' ? String(suggestion.ratePerKg) : f.rate }));
  };

  const amount = lineError(form) || String(form.rate).trim() === '' ? null
    : computeCosting([{ id: 'x', quantityKg: form.quantityKg, rate: form.rate }]).rows[0].amount;
  const manual = form.quantityKg !== '' && autoQuantity(form.bags, form.bagWeightKg) !== '' && isManualQuantity(form);

  const submit = (event) => {
    event.preventDefault();
    const problem = lineError(form);
    if (problem) { setError(problem); return; }
    const { text: _typed, ...next } = form;
    onSave(next);
  };

  return (
    <Overlay title={adding ? 'Add raw material' : `Edit ${line.name}`} onClose={onCancel}>
      <form onSubmit={submit}>
        <label style={label}>Raw material
          <input style={field} list="costing-materials" aria-label="Raw material" placeholder="Type to search the master" autoFocus
            value={form.text} onChange={(e) => chooseMaterial(e.target.value)} />
          <datalist id="costing-materials">
            {materials.map((m) => <option key={m.id} value={materialLabel(m)} />)}
          </datalist>
        </label>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <label style={label}>Number of bags
            <input style={field} aria-label="Number of bags" inputMode="numeric" value={form.bags} onChange={(e) => setBags({ bags: e.target.value })} />
          </label>
          <label style={label}>Bag weight (kg)
            <input style={field} aria-label="Bag weight (kg)" inputMode="decimal" value={form.bagWeightKg} onChange={(e) => setBags({ bagWeightKg: e.target.value })} />
          </label>
          <label style={label}>Total quantity (kg)
            <input style={field} aria-label="Total quantity (kg)" inputMode="decimal" value={form.quantityKg} onChange={(e) => set({ quantityKg: e.target.value })} />
          </label>
          <label style={label}>Rate per kg (₹)
            <input style={field} aria-label="Rate per kg" inputMode="decimal" value={form.rate} onChange={(e) => set({ rate: e.target.value })} />
          </label>
        </div>
        {manual && <p style={{ fontSize: '0.8rem', color: 'var(--warning, #B54708)', marginBottom: 8 }}>Manual quantity: it differs from bags × bag weight ({autoQuantity(form.bags, form.bagWeightKg)} kg).</p>}
        {form.suggestion && String(form.rate) !== String(form.suggestion.ratePerKg) && (
          <p className="text-secondary" style={{ fontSize: '0.8rem', marginBottom: 8 }}>
            Price Master ₹{form.suggestion.ratePerKg}{' '}
            <button type="button" onClick={() => set({ rate: String(form.suggestion.ratePerKg) })}
              style={{ border: 0, background: 'none', color: 'var(--primary)', cursor: 'pointer', fontWeight: 700 }}>Use</button>
          </p>
        )}
        <label style={label}>Remarks
          <input style={field} aria-label="Remarks" maxLength={500} value={form.remarks} onChange={(e) => set({ remarks: e.target.value })} />
        </label>
        <p style={{ fontWeight: 600 }}>Amount: {formatRupee(amount)}</p>
        {error && <p role="alert" style={{ color: 'var(--danger, #D92D20)', fontWeight: 600, marginTop: 6 }}>{error}</p>}
        <p className="text-secondary" style={{ fontSize: '0.78rem', marginTop: 8 }}>Applies to this working copy. Press Save Costing to store it as a new revision.</p>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: '0.9rem' }}>
          <button type="button" className="btn btn-secondary" onClick={onCancel}>Cancel</button>
          <button type="submit" className="btn btn-primary">{adding ? 'Add Raw Material' : 'Save Changes'}</button>
        </div>
      </form>
    </Overlay>
  );
}
