import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardCheck, RefreshCw, AlertCircle, PlugZap, CheckCircle2, XCircle, ArrowLeft, History, Trash2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { formatInr, monthStart, quantityLabel, workTypeLabel, isPermissionError } from '../lib/labourHisaabData';
import { formatIst, formatIstTime, sortRegisters, registerTimeline, registerTotals, applyWorkingCountsToRegisters, decideRegister, deleteWorkEntry, singleFlight, EVENT_LABELS, isRegisterNotInstalled, diffAgainstApproved } from '../lib/labourApprovals';

/**
 * LH-DAILY-REGISTER-APPROVAL-01: approve or reject LabourHisaab daily registers (admin only).
 *
 * One register = one contractor's business date (proposal 252). Labour details stay read-only;
 * the ONLY write is lh_decide_daily_register, which the database restricts to CRM approvers
 * (is_admin) who are not members of that contractor, for the exact revision reviewed.
 */

const istToday = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);

const th = { padding: '0.6rem 0.75rem', textAlign: 'left', fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap' };
const td = { padding: '0.6rem 0.75rem', fontSize: '0.88rem', borderBottom: '1px solid var(--border)', verticalAlign: 'top' };
const tdNum = { ...td, textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' };
const STATUS_COLORS = { Pending: 'var(--warning, #B54708)', Approved: 'var(--success, #168A45)', Rejected: 'var(--danger, #D92D20)' };

const Badge = ({ status }) => (
  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: STATUS_COLORS[status] || 'inherit', border: `1px solid ${STATUS_COLORS[status] || 'var(--border)'}`, borderRadius: 999, padding: '0.1rem 0.5rem', whiteSpace: 'nowrap' }}>
    {status}
  </span>
);

export default function LabourHisaabApprovals() {
  const today = istToday();
  const [fromDate, setFromDate] = useState(monthStart(today));
  const [toDate, setToDate] = useState(today);
  const [contractorId, setContractorId] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('Pending');
  const [state, setState] = useState('loading'); // loading | ready | not_installed | no_access | error
  const [errorText, setErrorText] = useState('');
  const [contractors, setContractors] = useState([]);
  const [registers, setRegisters] = useState([]);
  const [openId, setOpenId] = useState(null);
  const [detail, setDetail] = useState(null); // { register, entries, lines, events, users }
  const [detailError, setDetailError] = useState('');
  const [confirm, setConfirm] = useState(null); // { decision }
  const [deleteConfirm, setDeleteConfirm] = useState(null); // entry
  const [deleting, setDeleting] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null); // { kind: 'success' | 'error', text }

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setState('loading');
    try {
      const [cRes, rRes, linesRes, statusRes] = await Promise.all([
        supabase.from('contractors').select('id, name, is_active').order('name'),
        (() => {
          let q = supabase.from('v_lh_daily_registers')
            .select('*') // 252 columns + 253 last_approved_* / edited_after_approval when installed
            .gte('work_date', fromDate).lte('work_date', toDate).order('work_date', { ascending: false }).limit(1000);
          if (contractorId !== 'ALL') q = q.eq('contractor_id', contractorId);
          if (statusFilter !== 'ALL') q = q.eq('status', statusFilter);
          return q;
        })(),
        (() => {
          let q = supabase.from('v_labour_work_lines')
            .select('contractor_id, work_date, labourer_id, allocated_amount')
            .gte('work_date', fromDate).lte('work_date', toDate);
          if (contractorId !== 'ALL') q = q.eq('contractor_id', contractorId);
          return q;
        })(),
        (() => {
          let q = supabase.from('labour_daily_labourer_status')
            .select('contractor_id, work_date, labourer_id, is_active')
            .gte('work_date', fromDate).lte('work_date', toDate);
          if (contractorId !== 'ALL') q = q.eq('contractor_id', contractorId);
          return q;
        })(),
      ]);
      if (cRes.error) throw cRes.error;
      if (rRes.error) throw rRes.error;
      setContractors(cRes.data || []);
      const rawRegs = rRes.data || [];
      const reconciledRegs = linesRes.error
        ? rawRegs
        : applyWorkingCountsToRegisters(rawRegs, linesRes.data || [], statusRes.error ? [] : (statusRes.data || []));
      setRegisters(reconciledRegs);
      setState('ready');
    } catch (e) {
      if (isRegisterNotInstalled(e)) setState('not_installed');
      else if (isPermissionError(e)) setState('no_access');
      else { setErrorText(e?.message || 'Unknown error'); setState('error'); }
    }
  }, [fromDate, toDate, contractorId, statusFilter]);

  useEffect(() => { load(); }, [load]);

  // Registers submitted from the phones appear without a reload (tab focus / every 60 s).
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') load({ silent: true }); };
    const timer = setInterval(refresh, 60000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh); };
  }, [load]);

  // keepNotice: re-open after a decision without wiping its success/failure message.
  const openRegister = useCallback(async (reg, { keepNotice = false } = {}) => {
    setOpenId(reg.id); setDetail(null); setDetailError(''); setConfirm(null); setReason('');
    if (!keepNotice) setNotice(null);
    try {
      const [eRes, lRes, evRes, stRes] = await Promise.all([
        supabase.from('daily_work_entries')
          .select('id, work_date, work_type, rate_snapshot, rate_unit_snapshot, total_weight_kg, total_bags, total_batches, calculated_labour_amount, notes, recorded_at, work_completed_at, created_at, updated_at, created_by, updated_by')
          .eq('contractor_id', reg.contractor_id).eq('work_date', reg.work_date),
        supabase.from('v_labour_work_lines')
          .select('work_entry_id, labourer_id, labourer_name, allocated_amount')
          .eq('contractor_id', reg.contractor_id).eq('work_date', reg.work_date),
        supabase.from('labour_daily_register_events')
          .select('id, action, from_status, to_status, revision, reason, actor, at')
          .eq('register_id', reg.id).order('at', { ascending: true }),
        supabase.from('labour_daily_labourer_status')
          .select('contractor_id, work_date, labourer_id, is_active')
          .eq('contractor_id', reg.contractor_id).eq('work_date', reg.work_date),
      ]);
      for (const r of [eRes, lRes, evRes]) if (r.error) throw r.error;
      const dayStatusRows = stRes.error ? [] : (stRes.data || []);
      // Reviewed versions (proposal 253). Before 253 is installed there are none — not an error.
      const snRes = await supabase.from('labour_daily_register_snapshots')
        .select('id, revision, decision, reason, decided_by, decided_at, entry_count, total_amount, entries, backfilled')
        .eq('register_id', reg.id).order('decided_at', { ascending: true });
      const snapshots = snRes.error ? [] : (snRes.data || []);
      // Names for people ids (CRM users); unknown ids are shown shortened, never guessed.
      const ids = [...new Set([...(eRes.data || []).flatMap(e => [e.created_by, e.updated_by]), ...(evRes.data || []).map(e => e.actor),
        ...snapshots.map(s => s.decided_by), reg.decided_by].filter(Boolean))];
      let users = {};
      if (ids.length) {
        const { data: u } = await supabase.from('app_users').select('id, email').in('id', ids);
        users = Object.fromEntries((u || []).map(x => [x.id, x.email]));
      }
      setDetail({ register: reg, entries: eRes.data || [], lines: lRes.data || [], dayStatusRows, events: evRes.data || [], snapshots, users });
    } catch (e) {
      setDetailError(e?.message || 'Could not load the register.');
    }
  }, []);

  const who = (id) => (!id ? '—' : detail?.users?.[id] || `${String(id).slice(0, 8)}…`);

  // LH-CRM-APPROVAL-ACTION-FIX-10: one request at a time (a ref, so a fast double click cannot
  // send a second request before React re-renders); success only when the database returns the
  // new status; afterwards the list and this register refresh WITHOUT wiping the message.
  const reloadRegister = async (reg, message) => {
    await load({ silent: true });
    const { data } = await supabase.from('v_lh_daily_registers').select('*').eq('id', reg.id).maybeSingle();
    setNotice(message);
    if (data) await openRegister(data, { keepNotice: true });
  };
  const stateRef = useRef({});
  // Latest values for the single-flight handler (created once): never a stale filter or register.
  stateRef.current = { detail, confirm, reason, reloadRegister };
  const decideOnce = useRef(null);
  if (!decideOnce.current) decideOnce.current = singleFlight(async () => {
    const { detail: d, confirm: c, reason: why, reloadRegister: reload } = stateRef.current;
    if (!d || !c) return;
    setBusy(true); setNotice(null);
    const reg = d.register;
    const confirm = c; const reason = why; // values at click time
    try {
      const out = await decideRegister({ rpc: (name, args) => supabase.rpc(name, args), register: reg, decision: confirm.decision, reason });
      if (out.ok) {
        setConfirm(null); setReason('');
        await reload(reg, { kind: 'success', text: out.message });
      } else if (out.stale) {
        await reload(reg, { kind: 'error', text: out.message });
      } else {
        setNotice({ kind: 'error', text: out.message });
      }
    } catch (e) {
      setNotice({ kind: 'error', text: `Not saved: ${e?.message || e}` });
    } finally {
      setBusy(false);
    }
  });
  const decide = () => decideOnce.current();

  const handleDeleteEntry = async () => {
    if (!deleteConfirm || !detail) return;
    setDeleting(true);
    setNotice(null);
    const toDeleteId = deleteConfirm.id;
    try {
      const out = await deleteWorkEntry({
        rpc: (name, args) => supabase.rpc(name, args),
        workEntryId: toDeleteId,
        reason: 'Deleted incorrect entry',
      });
      if (out.ok) {
        const remainingEntries = detail.entries.filter(e => e.id !== toDeleteId);
        const remainingLines = detail.lines.filter(l => l.work_entry_id !== toDeleteId);
        const newTotals = registerTotals(remainingEntries, remainingLines);
        setDetail(prev => {
          if (!prev) return null;
          return {
            ...prev,
            entries: remainingEntries,
            lines: remainingLines,
            register: {
              ...prev.register,
              status: 'Pending',
              revision: (Number(prev.register.revision) || 0) + 1,
              entry_count: newTotals.entries,
              labourer_count: newTotals.labourers,
              total_bags: newTotals.bags,
              total_amount: newTotals.amount,
            },
          };
        });
        setRegisters(prev => prev.map(r => r.id === detail.register.id ? {
          ...r,
          status: 'Pending',
          revision: (Number(r.revision) || 0) + 1,
          entry_count: newTotals.entries,
          labourer_count: newTotals.labourers,
          total_bags: newTotals.bags,
          total_amount: newTotals.amount,
        } : r));
        setDeleteConfirm(null);
        await reloadRegister(detail.register, { kind: 'success', text: 'Work entry deleted successfully.' });
      } else {
        setNotice({ kind: 'error', text: out.message });
        setDeleteConfirm(null);
      }
    } catch (e) {
      setNotice({ kind: 'error', text: `Could not delete entry: ${e?.message || e}` });
      setDeleteConfirm(null);
    } finally {
      setDeleting(false);
    }
  };

  const timeline = useMemo(() => (detail ? registerTimeline(detail.entries, detail.lines, detail.dayStatusRows) : []), [detail]);
  const totals = useMemo(() => (detail ? registerTotals(detail.entries, detail.lines, detail.dayStatusRows) : null), [detail]);
  const list = useMemo(() => sortRegisters(registers), [registers]);
  // Last APPROVED version of this day (proposal 253) and how the current day differs from it.
  const lastApproved = useMemo(() => (detail ? [...(detail.snapshots || [])].reverse().find(s => s.decision === 'Approved') || null : null), [detail]);
  const changes = useMemo(() => (detail && lastApproved ? diffAgainstApproved(lastApproved.entries, detail.entries, detail.lines) : []), [detail, lastApproved]);
  const changed = changes.filter(c => c.change !== 'same');
  const fmtVal = (field, v) => (v === null || v === undefined || v === '' ? '—'
    : field === 'calculated_labour_amount' || field === 'rate_snapshot' ? formatInr(v)
    : field === 'work_completed_at' ? formatIstTime(v)
    : field === 'work_type' ? workTypeLabel(v) : String(v));
  const rangeInvalid = !fromDate || !toDate || fromDate > toDate;

  const header = (
    <div className="page-header" style={{ marginBottom: '1.25rem' }}>
      <div>
        <h1 style={{ fontSize: '1.75rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <ClipboardCheck size={26} /> Labour register approvals
        </h1>
        <p className="text-secondary" style={{ fontSize: '0.95rem' }}>
          Daily labour registers from the LabourHisaab app (one per contractor per day). Review the work, then approve or reject.{' '}
          <Link to="/labour-hisaab" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><ArrowLeft size={14} /> Labour Hisaab</Link>
        </p>
      </div>
    </div>
  );

  if (state === 'not_installed') {
    return (
      <div className="animate-fade-in">
        {header}
        <div className="card" role="status" style={{ padding: '2rem', textAlign: 'center', maxWidth: 720 }}>
          <PlugZap size={40} className="text-warning" style={{ margin: '0 auto 0.75rem' }} aria-hidden="true" />
          <h2 style={{ fontSize: '1.2rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.5rem' }}>Daily register approval is not installed yet.</h2>
          <p className="text-secondary" style={{ fontSize: '0.95rem', lineHeight: 1.6 }}>The approval tables (proposal 252) are not in the database yet, so there is nothing to approve.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="animate-fade-in">
      {header}

      <div className="card" style={{ padding: '1rem', marginBottom: '1rem', display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'flex-end' }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.8rem' }} className="text-secondary">
          From<input type="date" value={fromDate} max={toDate || undefined} onChange={e => setFromDate(e.target.value)} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.8rem' }} className="text-secondary">
          To<input type="date" value={toDate} min={fromDate || undefined} onChange={e => setToDate(e.target.value)} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.8rem', minWidth: 180 }} className="text-secondary">
          Contractor
          <select value={contractorId} onChange={e => setContractorId(e.target.value)}>
            <option value="ALL">All contractors</option>
            {contractors.map(c => <option key={c.id} value={c.id}>{c.name}{c.is_active ? '' : ' (archived)'}</option>)}
          </select>
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.8rem' }} className="text-secondary">
          Status
          <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
            <option value="Pending">Pending</option><option value="Approved">Approved</option>
            <option value="Rejected">Rejected</option><option value="ALL">All</option>
          </select>
        </label>
        <button className="btn btn-secondary" onClick={() => load()} disabled={state === 'loading' || rangeInvalid} style={{ height: 38, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {rangeInvalid ? (
        <div className="card" style={{ padding: '1rem' }}><AlertCircle size={16} className="text-danger" /> Choose a valid date range.</div>
      ) : state === 'loading' ? (
        <div className="card" style={{ padding: '2rem', textAlign: 'center' }} role="status">Loading registers…</div>
      ) : state === 'no_access' ? (
        <div className="card" style={{ padding: '1.5rem' }} role="alert"><AlertCircle size={18} className="text-danger" /> Only CRM admins can review labour registers.</div>
      ) : state === 'error' ? (
        <div className="card" style={{ padding: '1.5rem' }} role="alert"><AlertCircle size={18} className="text-danger" /> Could not load registers: {errorText}</div>
      ) : list.length === 0 ? (
        <div className="card" style={{ padding: '2rem', textAlign: 'center' }} role="status">No {statusFilter === 'ALL' ? '' : `${statusFilter.toLowerCase()} `}registers for this period.</div>
      ) : (
        <div className="card" style={{ padding: 0, overflowX: 'auto', marginBottom: '1.25rem' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr>
              <th style={th}>Date</th><th style={th}>Contractor</th><th style={th}>Status</th>
              <th style={{ ...th, textAlign: 'right' }}>Entries</th><th style={{ ...th, textAlign: 'right' }}>Labourers</th>
              <th style={{ ...th, textAlign: 'right' }}>Total</th><th style={th}>Last change</th><th style={th} />
            </tr></thead>
            <tbody>
              {list.map(r => (
                <tr key={r.id} style={r.id === openId ? { background: 'var(--bg-secondary, rgba(0,0,0,0.03))' } : undefined}>
                  <td style={{ ...td, whiteSpace: 'nowrap' }}>{r.work_date}</td>
                  <td style={td}>{r.contractor_name}</td>
                  <td style={td}>
                    <Badge status={r.status} />
                    {r.edited_after_approval ? <div style={{ fontSize: '0.72rem', color: STATUS_COLORS.Pending, marginTop: 2 }}>Edited after approval</div> : null}
                  </td>
                  <td style={tdNum}>{r.entry_count}</td>
                  <td style={tdNum}>{r.labourer_count}</td>
                  <td style={tdNum}>{formatInr(r.total_amount)}</td>
                  <td style={{ ...td, whiteSpace: 'nowrap' }}>{formatIst(r.updated_at)}</td>
                  <td style={td}><button className="btn btn-secondary" onClick={() => openRegister(r)}>Review</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {openId && (detailError ? (
        <div className="card" style={{ padding: '1rem' }} role="alert"><AlertCircle size={16} className="text-danger" /> {detailError}</div>
      ) : !detail ? (
        <div className="card" style={{ padding: '1.5rem', textAlign: 'center' }} role="status">Loading register…</div>
      ) : (
        <div className="card" style={{ padding: '1rem' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '0.75rem', alignItems: 'center', marginBottom: '0.75rem' }}>
            <div>
              <h2 style={{ fontSize: '1.1rem', fontWeight: 600, color: 'var(--text-primary)', margin: 0 }}>
                {detail.register.contractor_name} · {detail.register.work_date} <Badge status={detail.register.status} />
              </h2>
              <div className="text-muted" style={{ fontSize: '0.8rem' }}>
                Revision {detail.register.revision}
                {detail.register.decided_at ? ` · ${detail.register.status} by ${who(detail.register.decided_by)} at ${formatIst(detail.register.decided_at)}` : ''}
              </div>
              {detail.register.status === 'Rejected' ? <div style={{ fontSize: '0.85rem', color: STATUS_COLORS.Rejected }}>Reason: {detail.register.rejection_reason}</div> : null}
            </div>
            {detail.register.status === 'Pending' && !confirm ? (
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn btn-primary" disabled={!timeline.length} onClick={() => { setConfirm({ decision: 'Approved' }); setNotice(null); }} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                  <CheckCircle2 size={16} /> Approve
                </button>
                <button className="btn btn-secondary" onClick={() => { setConfirm({ decision: 'Rejected' }); setNotice(null); }} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                  <XCircle size={16} /> Reject
                </button>
              </div>
            ) : null}
          </div>

          {lastApproved && detail.register.status !== 'Approved' ? (
            <div className="card" style={{ padding: '0.75rem', marginBottom: '0.75rem', border: `1px solid ${STATUS_COLORS.Pending}` }} role="note">
              <div style={{ fontWeight: 600 }}>
                Edit to a previously approved register — approved {formatIst(lastApproved.decided_at)} by {who(lastApproved.decided_by)}
                {' '}(revision {lastApproved.revision}, {lastApproved.entry_count} entries, {formatInr(lastApproved.total_amount)}).
              </div>
              <div className="text-secondary" style={{ fontSize: '0.85rem', margin: '4px 0 6px' }}>
                The approved values below stay on record; the revised values are Pending until you decide. Current total {formatInr(totals.amount)}.
              </div>
              {changed.length === 0 ? (
                <div style={{ fontSize: '0.85rem' }}>No differences from the approved version.</div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }} aria-label="Original vs revised">
                    <thead><tr><th style={th}>Entry</th><th style={th}>Change</th><th style={th}>Field</th><th style={th}>Approved (original)</th><th style={th}>Revised (pending)</th><th style={th}>Edited by</th></tr></thead>
                    <tbody>
                      {changed.flatMap(c => {
                        const label = workTypeLabel((c.after || c.before).work_type);
                        const editor = c.after ? `${who(c.after.updated_by || c.after.created_by)} · ${formatIst(c.after.updated_at)}` : '—';
                        if (c.change !== 'edited') {
                          return [<tr key={c.id}><td style={td}>{label}</td><td style={td}>{c.change === 'added' ? 'Added after approval' : 'Removed after approval'}</td>
                            <td style={td}>Amount</td><td style={td}>{c.before ? formatInr(c.before.calculated_labour_amount) : '—'}</td>
                            <td style={td}>{c.after ? formatInr(c.after.calculated_labour_amount) : '—'}</td><td style={td}>{editor}</td></tr>];
                        }
                        return c.fields.map((f, i) => (
                          <tr key={`${c.id}-${f.field}`}>
                            <td style={td}>{i === 0 ? label : ''}</td><td style={td}>{i === 0 ? 'Edited' : ''}</td><td style={td}>{f.label}</td>
                            <td style={td}>{fmtVal(f.field, f.before)}</td><td style={{ ...td, fontWeight: 600 }}>{fmtVal(f.field, f.after)}</td>
                            <td style={td}>{i === 0 ? editor : ''}</td>
                          </tr>
                        ));
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : null}

          {confirm ? (
            <div className="card" style={{ padding: '0.75rem', marginBottom: '0.75rem', border: `1px solid ${STATUS_COLORS[confirm.decision]}` }} role="dialog" aria-label="Confirm decision">
              <div style={{ fontWeight: 600, marginBottom: 6 }}>
                {confirm.decision === 'Approved' ? 'Approve' : 'Reject'} {detail.register.contractor_name}'s register for {detail.register.work_date}
                {' '}({totals.entries} entries, {formatInr(totals.amount)})?
              </div>
              {confirm.decision === 'Rejected' ? (
                <textarea value={reason} onChange={e => setReason(e.target.value)} rows={3} maxLength={1000} placeholder="Reason the operator will see (required)" style={{ width: '100%', marginBottom: 8 }} />
              ) : null}
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn btn-primary" disabled={busy} onClick={decide}>{busy ? 'Saving…' : `Confirm ${confirm.decision === 'Approved' ? 'approval' : 'rejection'}`}</button>
                <button className="btn btn-secondary" disabled={busy} onClick={() => { setConfirm(null); setReason(''); }}>Cancel</button>
              </div>
            </div>
          ) : null}
          {deleteConfirm ? (
            <div className="card" style={{ padding: '0.85rem 1rem', marginBottom: '0.75rem', border: '1px solid var(--danger, #D92D20)', background: 'rgba(217, 45, 32, 0.04)', borderRadius: 8 }} role="dialog" aria-label="Confirm entry deletion">
              <div style={{ fontWeight: 700, fontSize: '0.98rem', color: 'var(--danger, #D92D20)', marginBottom: 4 }}>
                Delete this entry?
              </div>
              <div className="text-secondary" style={{ fontSize: '0.88rem', marginBottom: 10 }}>
                This will permanently remove the selected work entry from this labour record.
              </div>
              <div style={{ background: 'var(--surface, #fff)', padding: '0.55rem 0.75rem', borderRadius: 6, border: '1px solid var(--border)', fontSize: '0.85rem', marginBottom: 12, display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center' }}>
                <div><strong>Work:</strong> {workTypeLabel(deleteConfirm.work_type)}</div>
                <div><strong>Quantity:</strong> {quantityLabel(deleteConfirm)}</div>
                <div><strong>Amount:</strong> {formatInr(deleteConfirm.calculated_labour_amount)}</div>
                {deleteConfirm.labourers?.length ? (
                  <div><strong>Labourers:</strong> {deleteConfirm.labourers.map(l => l.name).join(', ')}</div>
                ) : null}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn" disabled={deleting} onClick={handleDeleteEntry} style={{ background: 'var(--danger, #D92D20)', color: '#fff', border: 'none', padding: '0.45rem 0.9rem', borderRadius: 6, fontWeight: 600, cursor: deleting ? 'not-allowed' : 'pointer' }}>
                  {deleting ? 'Deleting…' : 'Delete Entry'}
                </button>
                <button type="button" className="btn btn-secondary" disabled={deleting} onClick={() => setDeleteConfirm(null)} style={{ padding: '0.45rem 0.9rem', borderRadius: 6, fontWeight: 500 }}>
                  Cancel
                </button>
              </div>
            </div>
          ) : null}
          {notice ? (
            <div role={notice.kind === 'error' ? 'alert' : 'status'} style={{ fontSize: '0.9rem', marginBottom: '0.75rem', padding: '0.6rem 0.75rem', borderRadius: 8, fontWeight: 600,
              border: `1px solid ${notice.kind === 'error' ? STATUS_COLORS.Rejected : STATUS_COLORS.Approved}`, color: notice.kind === 'error' ? STATUS_COLORS.Rejected : STATUS_COLORS.Approved }}>
              {notice.kind === 'error' ? '✕ ' : '✓ '}{notice.text}
            </div>
          ) : null}

          {timeline.length === 0 ? (
            <div className="text-secondary" style={{ padding: '1rem 0' }}>This register has no work entries (they were removed after it was created).</div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead><tr>
                  <th style={th}>Completed</th><th style={th}>Recorded</th><th style={th}>Work</th><th style={th}>Quantity</th>
                  <th style={{ ...th, textAlign: 'right' }}>Amount</th><th style={th}>Labourers</th><th style={th}>Entered by</th>
                  <th style={{ ...th, textAlign: 'center', width: 60 }}>Action</th>
                </tr></thead>
                <tbody>
                  {timeline.map(e => (
                    <tr key={e.id}>
                      <td style={{ ...td, whiteSpace: 'nowrap' }}>{formatIstTime(e.work_completed_at)}</td>
                      <td style={{ ...td, whiteSpace: 'nowrap' }} title={`Received by server ${formatIst(e.created_at)}`}>{formatIstTime(e.recorded_at)}</td>
                      <td style={td}>{workTypeLabel(e.work_type)}</td>
                      <td style={td}>{quantityLabel(e)}</td>
                      <td style={tdNum}>{formatInr(e.calculated_labour_amount)}</td>
                      <td style={td}>{e.labourers.length ? e.labourers.map(l => `${l.name} (${formatInr(l.amount)})`).join(', ') : '—'}</td>
                      <td style={td}>{who(e.created_by)}{e.updated_by && e.updated_by !== e.created_by ? ` · edited by ${who(e.updated_by)}` : ''}</td>
                      <td style={{ ...td, textAlign: 'center', verticalAlign: 'middle' }}>
                        <button
                          type="button"
                          className="btn-icon"
                          onClick={() => { setDeleteConfirm(e); setNotice(null); }}
                          title="Delete this work entry"
                          aria-label={`Delete ${workTypeLabel(e.work_type)} entry`}
                          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--danger, #D92D20)', padding: '4px', borderRadius: 4, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                        >
                          <Trash2 size={15} />
                        </button>
                      </td>
                    </tr>
                  ))}
                  <tr>
                    <td style={{ ...td, fontWeight: 600 }} colSpan={4}>Total · {totals.entries} entries · {totals.labourers} labourers · {totals.bags} bags</td>
                    <td style={{ ...tdNum, fontWeight: 700 }}>{formatInr(totals.amount)}</td><td style={td} colSpan={3} />
                  </tr>
                </tbody>
              </table>
            </div>
          )}

          <h3 style={{ fontSize: '0.95rem', fontWeight: 600, margin: '1rem 0 0.5rem', display: 'flex', gap: 6, alignItems: 'center' }}><History size={16} /> Approval history</h3>
          <ul style={{ margin: 0, paddingLeft: '1.1rem', fontSize: '0.85rem' }}>
            {detail.events.map(ev => (
              <li key={ev.id}>{formatIst(ev.at)} — {EVENT_LABELS[ev.action] || ev.action} (rev {ev.revision}){ev.actor ? ` by ${who(ev.actor)}` : ''}{ev.reason ? `: ${ev.reason}` : ''}</li>
            ))}
          </ul>
          {detail.snapshots?.length ? (
            <>
              <h3 style={{ fontSize: '0.95rem', fontWeight: 600, margin: '1rem 0 0.5rem' }}>Reviewed versions (kept permanently)</h3>
              <ul style={{ margin: 0, paddingLeft: '1.1rem', fontSize: '0.85rem' }}>
                {detail.snapshots.map(s => (
                  <li key={s.id}>
                    Revision {s.revision} — <span style={{ color: STATUS_COLORS[s.decision] }}>{s.decision}</span> {formatIst(s.decided_at)} by {who(s.decided_by)}
                    {' '}· {s.entry_count} entries · {formatInr(s.total_amount)}{s.reason ? ` · reason: ${s.reason}` : ''}{s.backfilled ? ' · recorded at install of 253' : ''}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </div>
      ))}
    </div>
  );
}
