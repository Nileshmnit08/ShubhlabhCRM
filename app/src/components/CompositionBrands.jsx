import React, { useState } from 'react';
import { supabase } from '../lib/supabase';

/**
 * LH-COMPOSITION-BRAND-MESH-MASTER-01: the shared brand master (admin only, enforced by row level
 * security). Brands are switched off, never deleted; past records keep the name they were made with.
 */

const field = { padding: '0.45rem 0.65rem', border: '1px solid var(--border)', borderRadius: 8, background: 'var(--bg-surface)', color: 'var(--text-primary)' };
const td = { padding: '0.45rem 0.7rem', fontSize: '0.88rem', borderBottom: '1px solid var(--border)', textAlign: 'left' };

export default function CompositionBrands({ brands, onChanged }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [editing, setEditing] = useState(null); // { id, name, description }
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (action) => {
    setBusy(true);
    setMessage('');
    try {
      const done = await action();
      if (done) setMessage(done);
      await onChanged();
    } catch (e) {
      setMessage(e?.code === '23505' ? 'Another brand already has this name.' : `Not saved: ${e?.message || e}`);
    } finally {
      setBusy(false);
    }
  };

  const add = (event) => {
    event.preventDefault();
    if (!name.trim()) return;
    run(async () => {
      const { data, error } = await supabase.rpc('co_create_brand', { p_request_id: crypto.randomUUID(), p_name: name, p_description: description });
      if (error) throw error;
      if (data.outcome !== 'created') return `"${data.brand.name}" already exists${data.outcome === 'inactive' ? ' (inactive — activate it below)' : ''}.`;
      setName('');
      setDescription('');
      return `"${data.brand.name}" added.`;
    });
  };

  const update = (id, patch) => run(async () => {
    const { error } = await supabase.from('brands').update(patch).eq('id', id).select('id').single();
    if (error) throw error;
    setEditing(null);
    return '';
  });

  return (
    <details className="glass-panel" style={{ padding: '1.1rem', marginBottom: '1rem' }}>
      <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Brand master ({brands.length})</summary>
      <form onSubmit={add} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, margin: '0.75rem 0' }}>
        <input style={field} aria-label="New brand name" placeholder="New brand name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        <input style={{ ...field, flex: '1 1 220px' }} aria-label="New brand description" placeholder="Description (optional)" maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />
        <button className="btn btn-primary" disabled={busy || !name.trim()}>Add brand</button>
      </form>
      {message && <p role="status" style={{ fontWeight: 600, marginBottom: 8 }}>{message}</p>}
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>{['Brand', 'Description', 'Added by', 'Status', ''].map((h) => <th key={h} style={td}>{h}</th>)}</tr></thead>
          <tbody>
            {brands.map((b) => (editing?.id === b.id ? (
              <tr key={b.id}>
                <td style={td}><input style={field} aria-label="Brand name" maxLength={120} value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></td>
                <td style={td}><input style={field} aria-label="Brand description" maxLength={500} value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} /></td>
                <td style={td}>{b.created_by_name}</td>
                <td style={td}>{b.active ? 'Active' : 'Inactive'}</td>
                <td style={td}>
                  <button className="btn btn-primary" disabled={busy || !editing.name.trim()} onClick={() => update(b.id, { name: editing.name, description: editing.description.trim() || null })}>Save</button>{' '}
                  <button className="btn btn-secondary" disabled={busy} onClick={() => setEditing(null)}>Cancel</button>
                </td>
              </tr>
            ) : (
              <tr key={b.id}>
                <td style={td}>{b.name}</td>
                <td style={td}>{b.description || '—'}</td>
                <td style={td}>{b.created_by_name}</td>
                <td style={td}>{b.active ? 'Active' : 'Inactive'}</td>
                <td style={td}>
                  <button className="btn btn-secondary" disabled={busy} onClick={() => setEditing({ id: b.id, name: b.name, description: b.description || '' })}>Rename</button>{' '}
                  <button className="btn btn-secondary" disabled={busy} onClick={() => update(b.id, { active: !b.active })}>{b.active ? 'Deactivate' : 'Activate'}</button>
                </td>
              </tr>
            )))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
