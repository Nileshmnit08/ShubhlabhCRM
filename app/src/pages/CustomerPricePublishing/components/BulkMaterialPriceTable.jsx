import React, { useState, useMemo } from 'react';
import { Plus, Edit2, Trash2, Check, X, Send, AlertCircle } from 'lucide-react';
import {
  EXAMPLE_BULK_PRICE_ROWS,
  calculatePerKgRate,
  validateBulkRows,
  computeBulkSummary,
  matchRawMaterial,
} from '../utils/bulkPriceEntry';

export default function BulkMaterialPriceTable({
  allMaterials = [],
  onPublishRows,
  saving = false,
}) {
  const [rows, setRows] = useState(() => EXAMPLE_BULK_PRICE_ROWS.map((r) => ({ ...r })));
  const [editingId, setEditingId] = useState(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState(null);
  const [localError, setLocalError] = useState(null);

  const summary = useMemo(() => computeBulkSummary(rows), [rows]);
  const validation = useMemo(() => validateBulkRows(rows), [rows]);

  const handleFieldChange = (id, field, value) => {
    setLocalError(null);
    setRows((prev) =>
      prev.map((r) => {
        if (r.id !== id) return r;
        const updated = { ...r, [field]: value };
        if (field === 'rawMaterialId') {
          const mat = allMaterials.find((m) => m.id === value);
          if (mat) {
            updated.materialName = mat.name_hi || mat.name_en;
          }
        }
        return updated;
      })
    );
  };

  const handleAddRow = () => {
    setLocalError(null);
    const newId = `bulk-${Date.now()}`;
    const newRow = {
      id: newId,
      rawMaterialId: '',
      materialName: '',
      packingKg: '',
      totalPrice: '',
    };
    setRows((prev) => [...prev, newRow]);
    setEditingId(newId);
  };

  const handleDeleteRow = (id) => {
    setRows((prev) => prev.filter((r) => r.id !== id));
    if (editingId === id) setEditingId(null);
    setDeleteConfirmId(null);
  };

  const handlePublishClick = () => {
    setLocalError(null);
    if (!validation.isValid) {
      setLocalError('Please fix invalid packing weights, negative prices, or duplicate materials before publishing.');
      return;
    }
    onPublishRows(rows);
  };

  return (
    <div
      className="cv-panel"
      style={{
        marginTop: '1.5rem',
        padding: '1.25rem',
        background: 'var(--bg-surface, #FFFFFF)',
        border: '1px solid var(--border, #E2E8F0)',
        borderRadius: '12px',
      }}
    >
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.75rem',
          marginBottom: '1rem',
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)' }}>
            सामग्री अनुसार पैकिंग व प्रति किलो रेट (Material-wise Packing &amp; Rate Entry)
          </h2>
          <p style={{ margin: '0.2rem 0 0', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            प्रति किलो रेट = कुल भाव ÷ पैकिंग किलो (Automatically calculated; review before publishing).
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleAddRow}
            disabled={saving}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', padding: '0.45rem 0.85rem', fontSize: '0.84rem' }}
          >
            <Plus size={15} />
            + Add Material
          </button>

          <button
            type="button"
            className="btn btn-primary"
            onClick={handlePublishClick}
            disabled={saving || rows.length === 0}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', padding: '0.45rem 1rem', fontSize: '0.84rem' }}
          >
            <Send size={14} />
            Publish Prices
          </button>
        </div>
      </div>

      {/* Compact Summary Bar */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
          gap: '0.75rem',
          marginBottom: '1rem',
          padding: '0.75rem',
          borderRadius: '10px',
          background: 'var(--bg-base, #F8FAFC)',
          border: '1px solid var(--border, #E2E8F0)',
        }}
      >
        <div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>Total Materials</div>
          <div style={{ fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-primary)' }}>{summary.totalMaterials}</div>
        </div>
        <div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>Total Price Entries</div>
          <div style={{ fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-primary)' }}>{summary.totalPriceEntries}</div>
        </div>
        <div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>Average Price per KG</div>
          <div style={{ fontSize: '1.15rem', fontWeight: 700, color: '#059669' }}>
            {summary.avgPerKgRate !== null ? `₹${summary.avgPerKgRate.toFixed(2)}/kg` : '—'}
          </div>
        </div>
      </div>

      {localError && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            padding: '0.7rem 0.9rem',
            borderRadius: '8px',
            background: '#FEF2F2',
            border: '1px solid #FECACA',
            color: '#B91C1C',
            fontSize: '0.84rem',
            marginBottom: '0.9rem',
          }}
        >
          <AlertCircle size={15} />
          <span>{localError}</span>
        </div>
      )}

      {/* Table */}
      {rows.length === 0 ? (
        <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
          No material rows yet. Click &ldquo;+ Add Material&rdquo; to add one.
        </div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.88rem' }}>
            <thead>
              <tr
                style={{
                  borderBottom: '2px solid var(--border, #E2E8F0)',
                  color: 'var(--text-muted)',
                  fontSize: '0.78rem',
                }}
              >
                <th style={{ padding: '0.55rem 0.65rem', textAlign: 'left' }}>सामग्री</th>
                <th style={{ padding: '0.55rem 0.65rem', textAlign: 'right' }}>पैकिंग (किलो)</th>
                <th style={{ padding: '0.55rem 0.65rem', textAlign: 'right' }}>कुल भाव (₹)</th>
                <th style={{ padding: '0.55rem 0.65rem', textAlign: 'right' }}>प्रति किलो रेट (₹)</th>
                <th style={{ padding: '0.55rem 0.65rem', textAlign: 'right' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const isEditing = editingId === row.id;
                const calc = calculatePerKgRate(row.totalPrice, row.packingKg);
                const rowErr = validation.rowErrors.get(row.id);
                const matched = matchRawMaterial(row, allMaterials);

                return (
                  <tr
                    key={row.id}
                    style={{
                      borderBottom: '1px solid var(--border, #F1F5F9)',
                      background: rowErr ? 'rgba(239, 68, 68, 0.04)' : 'transparent',
                    }}
                  >
                    <td style={{ padding: '0.55rem 0.65rem', minWidth: '170px' }}>
                      {isEditing ? (
                        <div style={{ display: 'grid', gap: '0.35rem' }}>
                          {allMaterials.length > 0 && (
                            <select
                              value={row.rawMaterialId || matched?.id || ''}
                              onChange={(e) => handleFieldChange(row.id, 'rawMaterialId', e.target.value)}
                              style={{
                                padding: '0.35rem 0.5rem',
                                borderRadius: '6px',
                                border: '1px solid var(--border, #CBD5E1)',
                                fontSize: '0.82rem',
                              }}
                            >
                              <option value="">-- Select Master Material --</option>
                              {allMaterials.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.name_hi ? `${m.name_hi} (${m.name_en})` : m.name_en}
                                </option>
                              ))}
                            </select>
                          )}
                          <input
                            type="text"
                            value={row.materialName}
                            onChange={(e) => handleFieldChange(row.id, 'materialName', e.target.value)}
                            placeholder="सामग्री का नाम..."
                            style={{
                              padding: '0.35rem 0.5rem',
                              borderRadius: '6px',
                              border: '1px solid var(--border, #CBD5E1)',
                              fontSize: '0.84rem',
                            }}
                          />
                        </div>
                      ) : (
                        <div>
                          <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                            {row.materialName || '—'}
                          </div>
                          {rowErr && (
                            <div style={{ fontSize: '0.72rem', color: '#DC2626', marginTop: '2px' }}>{rowErr}</div>
                          )}
                        </div>
                      )}
                    </td>

                    <td style={{ padding: '0.55rem 0.65rem', textAlign: 'right', fontFamily: 'monospace' }}>
                      <input
                        type="number"
                        min="0.01"
                        step="any"
                        aria-label={`Packing kg for ${row.materialName || row.id}`}
                        value={row.packingKg}
                        onChange={(e) => handleFieldChange(row.id, 'packingKg', e.target.value)}
                        style={{
                          width: '90px',
                          textAlign: 'right',
                          padding: '0.32rem 0.45rem',
                          borderRadius: '6px',
                          border: '1px solid var(--border, #CBD5E1)',
                          fontSize: '0.85rem',
                        }}
                      />
                    </td>

                    <td style={{ padding: '0.55rem 0.65rem', textAlign: 'right', fontFamily: 'monospace' }}>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        aria-label={`Total price for ${row.materialName || row.id}`}
                        value={row.totalPrice}
                        onChange={(e) => handleFieldChange(row.id, 'totalPrice', e.target.value)}
                        style={{
                          width: '105px',
                          textAlign: 'right',
                          padding: '0.32rem 0.45rem',
                          borderRadius: '6px',
                          border: '1px solid var(--border, #CBD5E1)',
                          fontSize: '0.85rem',
                        }}
                      />
                    </td>

                    <td
                      style={{
                        padding: '0.55rem 0.65rem',
                        textAlign: 'right',
                        fontFamily: 'monospace',
                        fontWeight: 700,
                        color: calc.isValid ? '#059669' : '#DC2626',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {calc.isValid ? `₹${calc.roundedRate.toFixed(2)}` : '—'}
                    </td>

                    <td style={{ padding: '0.55rem 0.65rem', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {deleteConfirmId === row.id ? (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                          <button
                            type="button"
                            onClick={() => handleDeleteRow(row.id)}
                            title="Confirm Delete"
                            style={{ padding: '0.25rem 0.45rem', borderRadius: '6px', border: 'none', background: '#DC2626', color: '#FFF', cursor: 'pointer', fontSize: '0.75rem' }}
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteConfirmId(null)}
                            title="Cancel"
                            style={{ padding: '0.25rem 0.45rem', borderRadius: '6px', border: '1px solid #CBD5E1', background: '#FFF', cursor: 'pointer', fontSize: '0.75rem' }}
                          >
                            Cancel
                          </button>
                        </span>
                      ) : (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                          <button
                            type="button"
                            onClick={() => setEditingId(isEditing ? null : row.id)}
                            title={isEditing ? 'Done' : 'Edit'}
                            className="btn btn-secondary"
                            style={{ padding: '0.28rem 0.45rem', display: 'inline-flex', alignItems: 'center' }}
                          >
                            {isEditing ? <Check size={13} /> : <Edit2 size={13} />}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteConfirmId(row.id)}
                            title="Delete"
                            className="btn btn-secondary"
                            style={{ padding: '0.28rem 0.45rem', display: 'inline-flex', alignItems: 'center', color: '#DC2626' }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
