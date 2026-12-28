import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Phone,
  MessageSquare,
  MapPin,
  Edit3,
  History,
  Settings,
  Eye,
  X,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  SURVEY_STATUS,
  classifyFarmerByCriteria,
  fetchCustomerFarmerData,
  fetchFarmerVisitsPage,
  fetchFarmerFollowUps,
  saveFarmerProfileWithConcurrency,
  saveClassificationConfig,
} from '../lib/farmerProfile';
import { buildTelLink, buildWhatsAppLink } from '../lib/communicationHub';

const INTEREST_BADGE = {
  Hot: { bg: '#fef2f2', color: '#dc2626', border: '#fecaca' },
  Warm: { bg: '#fffbeb', color: '#d97706', border: '#fde68a' },
  Cold: { bg: '#eff6ff', color: '#2563eb', border: '#bfdbfe' },
};

const PROBLEM_OPTIONS = [
  'Low milk production',
  'Low milk fat',
  'High feed cost',
  'Low feed intake',
  'Animal body condition concerns',
  'Transition period feeding concerns',
  'Mineral nutrition concerns',
  'No major problem',
  'Other',
];

export default function CustomerFarmerProfileTab({ customerId, canEdit = false, userId = null }) {
  const [data, setData] = useState({
    profile: null,
    party: null,
    salesperson: null,
    history: [],
    visits: [],
    classificationConfig: [],
    products: [],
    notProvisioned: false,
    error: null,
  });
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [conflictMsg, setConflictMsg] = useState('');
  const [form, setForm] = useState({});

  // Paginated visits
  const [visitsPage, setVisitsPage] = useState(1);
  const [visitsData, setVisitsData] = useState({ rows: [], totalCount: 0, pageSize: 5 });
  const [visitsLoading, setVisitsLoading] = useState(false);
  const [selectedVisit, setSelectedVisit] = useState(null);

  // Follow-ups
  const [followUpFilter, setFollowUpFilter] = useState('ALL');
  const [followUps, setFollowUps] = useState([]);

  // Classification config modal
  const [configOpen, setConfigOpen] = useState(false);
  const [configRules, setConfigRules] = useState([]);
  const [configSaving, setConfigSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setConflictMsg('');
    const res = await fetchCustomerFarmerData(supabase, customerId);
    setData(res);
    setForm(res.profile || {});
    setConfigRules(res.classificationConfig || []);
    setLoading(false);
  }, [customerId]);

  const loadVisits = useCallback(
    async (page = 1) => {
      setVisitsLoading(true);
      const res = await fetchFarmerVisitsPage(supabase, customerId, { page, pageSize: 5 });
      setVisitsData(res);
      setVisitsPage(res.page);
      setVisitsLoading(false);
    },
    [customerId]
  );

  const loadFollowUps = useCallback(async () => {
    const res = await fetchFarmerFollowUps(supabase, {
      customerId,
      category: followUpFilter,
    });
    setFollowUps(res.rows || []);
  }, [customerId, followUpFilter]);

  useEffect(() => {
    load();
    loadVisits(1);
  }, [load, loadVisits]);

  useEffect(() => {
    loadFollowUps();
  }, [loadFollowUps]);

  const handleSave = async () => {
    setErrorMsg('');
    setConflictMsg('');
    setSaving(true);
    const res = await saveFarmerProfileWithConcurrency(supabase, {
      customerId,
      form,
      expectedUpdatedAt: data.profile?.updated_at || null,
      userId,
    });
    setSaving(false);
    if (res.conflict) {
      setConflictMsg(res.error);
      return;
    }
    if (!res.saved) {
      setErrorMsg(res.error || 'Failed to save farmer profile');
      return;
    }
    setEditing(false);
    await load();
  };

  const handleSaveConfig = async () => {
    setConfigSaving(true);
    const res = await saveClassificationConfig(supabase, configRules);
    setConfigSaving(false);
    if (!res.saved) {
      setErrorMsg(res.error || 'Failed to update classification rules');
      return;
    }
    setConfigOpen(false);
    await load();
  };

  if (loading) {
    return <div className="glass-panel" style={{ padding: '1.5rem' }}>Loading Dairy Farmer Profile...</div>;
  }

  if (data.notProvisioned) {
    return (
      <div className="glass-panel" style={{ padding: '1.5rem', border: '1px solid #f59e0b', background: '#fffbeb' }}>
        <h3 style={{ margin: 0, color: '#92400e' }}>Dairy Farmer Profile Schema Pending</h3>
        <p style={{ marginTop: '0.5rem', color: '#78350f' }}>
          Proposal <code>268_sprint_FA_FARMER_FIRST_VISIT_SURVEY_01.sql</code> has not been applied to production yet.
          Once approved and applied, First Visit Farmer Survey responses from Field Assist will appear here automatically.
        </p>
      </div>
    );
  }

  const p = data.profile || {};
  const party = data.party || {};
  const tierResult = classifyFarmerByCriteria(p, data.classificationConfig);
  const interestStyle = INTEREST_BADGE[p.interest_level] || { bg: '#f3f4f6', color: '#374151', border: '#d1d5db' };
  const lastVisit = visitsData.rows?.[0] || data.visits?.[0] || null;
  const lat = p.farm_latitude || p.latitude || party.latitude;
  const lng = p.farm_longitude || p.longitude || party.longitude;
  const totalVisitPages = Math.max(1, Math.ceil((visitsData.totalCount || 0) / (visitsData.pageSize || 5)));
  const telHref = buildTelLink(party.mobile);
  const waHref = buildWhatsAppLink(party.mobile, `Namaste ${party.display_name || party.legal_or_core_name || ''}`);

  const toggleProblem = (prob) => {
    const cur = Array.isArray(form.farmer_problems) ? form.farmer_problems : [];
    const next = cur.includes(prob) ? cur.filter((x) => x !== prob) : [...cur, prob];
    setForm((prev) => ({ ...prev, farmer_problems: next }));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {/* Header & Badges */}
      <div className="glass-panel" style={{ padding: '1.25rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h3 style={{ margin: 0 }}>Dairy Farmer Profile</h3>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.5rem' }}>
            <span className="badge badge-info">Survey: {p.survey_status || SURVEY_STATUS.NOT_STARTED}</span>
            <span className="badge" style={{ background: '#ecfdf5', color: '#047857', border: '1px solid #a7f3d0' }}>
              Farm Tier: {tierResult.tier || 'Not Classified'}
            </span>
            {p.interest_level && (
              <span className="badge" style={{ background: interestStyle.bg, color: interestStyle.color, border: `1px solid ${interestStyle.border}` }}>
                Sales Interest: {p.interest_level}
              </span>
            )}
          </div>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          {telHref && (
            <a href={telHref} className="btn btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
              <Phone size={15} /> Call
            </a>
          )}
          {waHref && (
            <a href={waHref} target="_blank" rel="noreferrer" className="btn btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
              <MessageSquare size={15} /> WhatsApp
            </a>
          )}
          <Link to="/customers/farmers/analytics" className="btn btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
            Farmer Analytics &amp; Opportunities
          </Link>
          {canEdit && (
            <>
              <button className="btn btn-secondary" onClick={() => setConfigOpen(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                <Settings size={15} /> Classification Rules
              </button>
              <button className="btn btn-primary" onClick={() => setEditing(!editing)} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                <Edit3 size={15} /> {editing ? 'Cancel Edit' : 'Edit Farmer Profile'}
              </button>
            </>
          )}
        </div>
      </div>

      {errorMsg && (
        <div style={{ padding: '0.75rem 1rem', background: '#fef2f2', color: '#b91c1c', borderRadius: 8, border: '1px solid #fecaca' }}>
          {errorMsg}
        </div>
      )}

      {conflictMsg && (
        <div style={{ padding: '0.75rem 1rem', background: '#fffbeb', color: '#92400e', borderRadius: 8, border: '1px solid #fde68a', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <AlertTriangle size={16} /> {conflictMsg}
          </span>
          <button className="btn btn-secondary" onClick={load} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
            <RefreshCw size={14} /> Reload Latest
          </button>
        </div>
      )}

      {/* Edit Form */}
      {editing && canEdit && (
        <div className="glass-panel" style={{ padding: '1.25rem', border: '1px solid var(--primary)' }}>
          <h4 style={{ marginTop: 0 }}>Update Farmer Profile (Old values are archived automatically)</h4>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '0.75rem' }}>
            {[
              ['farm_name', 'Farm Name', 'text'],
              ['village', 'Village', 'text'],
              ['tehsil', 'Tehsil', 'text'],
              ['district', 'District', 'text'],
              ['total_adult_cows', 'Total Adult Cows', 'number'],
              ['total_adult_buffaloes', 'Total Adult Buffaloes', 'number'],
              ['milking_cows', 'Milking Cows', 'number'],
              ['milking_buffaloes', 'Milking Buffaloes', 'number'],
              ['dry_animals', 'Dry Animals', 'number'],
              ['pregnant_animals', 'Pregnant Animals', 'number'],
              ['calves_heifers', 'Calves & Heifers', 'number'],
              ['daily_cow_milk_litres', 'Cow Milk (L/day)', 'number'],
              ['daily_buffalo_milk_litres', 'Buffalo Milk (L/day)', 'number'],
              ['cow_milk_fat_pct', 'Measured Cow Fat %', 'number'],
              ['buffalo_milk_fat_pct', 'Measured Buffalo Fat %', 'number'],
              ['fat_measurement_date', 'Fat Measured Date', 'date'],
              ['fat_measurement_source', 'Fat Source (Dairy/Lab)', 'text'],
              ['current_feed_brand', 'Current Feed Brand', 'text'],
              ['daily_concentrate_kg', 'Daily Feed (kg)', 'number'],
              ['monthly_feed_expenditure', 'Monthly Feed Spend (₹)', 'number'],
              ['expected_monthly_qty', 'Expected Monthly Req (kg)', 'number'],
              ['decision_maker', 'Decision Maker', 'text'],
              ['next_follow_up_date', 'Next Follow-up Date', 'date'],
            ].map(([field, label, type]) => (
              <div key={field}>
                <label style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{label}</label>
                <input
                  type={type}
                  value={form[field] ?? ''}
                  onChange={(e) => setForm((prev) => ({ ...prev, [field]: e.target.value }))}
                  style={{ width: '100%', padding: '0.45rem', borderRadius: 6, border: '1px solid var(--border)' }}
                />
              </div>
            ))}
            <div>
              <label style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Sales Interest</label>
              <select
                value={form.interest_level || ''}
                onChange={(e) => setForm((prev) => ({ ...prev, interest_level: e.target.value }))}
                style={{ width: '100%', padding: '0.45rem', borderRadius: 6, border: '1px solid var(--border)' }}
              >
                <option value="">-- Select --</option>
                <option value="Hot">Hot</option>
                <option value="Warm">Warm</option>
                <option value="Cold">Cold</option>
              </select>
            </div>
          </div>

          <div style={{ marginTop: '0.85rem' }}>
            <label style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '0.35rem' }}>Farmer Problems</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
              {PROBLEM_OPTIONS.map((prob) => {
                const active = Array.isArray(form.farmer_problems) && form.farmer_problems.includes(prob);
                return (
                  <button
                    key={prob}
                    type="button"
                    onClick={() => toggleProblem(prob)}
                    className={`btn ${active ? 'btn-primary' : 'btn-secondary'}`}
                    style={{ padding: '0.25rem 0.6rem', fontSize: '0.78rem' }}
                  >
                    {prob}
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ marginTop: '0.85rem' }}>
            <label style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Salesperson Remarks</label>
            <textarea
              rows={2}
              value={form.salesman_remarks || ''}
              onChange={(e) => setForm((prev) => ({ ...prev, salesman_remarks: e.target.value }))}
              style={{ width: '100%', padding: '0.45rem', borderRadius: 6, border: '1px solid var(--border)' }}
            />
          </div>

          <div style={{ marginTop: '1rem', display: 'flex', gap: '0.5rem' }}>
            <button className="btn btn-primary" disabled={saving} onClick={handleSave}>
              {saving ? 'Saving...' : 'Save Farmer Profile'}
            </button>
            <button className="btn btn-secondary" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </div>
      )}

      {/* Sections A - F */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '1rem' }}>
        {/* A. Farmer Overview */}
        <div className="glass-panel" style={{ padding: '1rem' }}>
          <h4 style={{ marginTop: 0 }}>A. Farmer Overview</h4>
          <div>Farmer Name: <strong>{party.display_name || party.legal_or_core_name || '—'}</strong></div>
          <div>Farm Name: <strong>{p.farm_name || '—'}</strong></div>
          <div>Mobile: <strong>{party.mobile || '—'}</strong></div>
          <div>Village / Tehsil / District: <strong>{[p.village || party.city, p.tehsil, p.district || party.state].filter(Boolean).join(', ') || '—'}</strong></div>
          <div>
            GPS Location:{' '}
            {lat && lng ? (
              <a href={`https://maps.google.com/?q=${lat},${lng}`} target="_blank" rel="noreferrer" style={{ color: 'var(--primary)' }}>
                <MapPin size={13} style={{ verticalAlign: 'middle' }} /> {Number(lat).toFixed(4)}, {Number(lng).toFixed(4)}
              </a>
            ) : (
              <strong>Not Captured</strong>
            )}
          </div>
          <div>Salesperson Assigned: <strong>{data.salesperson?.display_name || data.salesperson?.email || 'Unassigned'}</strong></div>
          <div>Last Visit Date: <strong>{lastVisit?.started_at ? new Date(lastVisit.started_at).toLocaleDateString() : '—'}</strong></div>
          <div>Next Follow-up: <strong>{p.next_follow_up_date || '—'}</strong></div>
        </div>

        {/* B. Dairy Farm Information */}
        <div className="glass-panel" style={{ padding: '1rem' }}>
          <h4 style={{ marginTop: 0 }}>B. Dairy Farm Information</h4>
          <div>Total Adult Cows: <strong>{p.total_adult_cows ?? '—'}</strong></div>
          <div>Total Adult Buffaloes: <strong>{p.total_adult_buffaloes ?? '—'}</strong></div>
          <div>Milking Animals (Cows / Buffaloes): <strong>{p.milking_cows ?? '—'} / {p.milking_buffaloes ?? '—'}</strong></div>
          <div>Dry Animals: <strong>{p.dry_animals ?? '—'}</strong></div>
          <div>Pregnant Animals: <strong>{p.pregnant_animals ?? '—'}</strong></div>
          <div>Calves &amp; Heifers: <strong>{p.calves_heifers ?? '—'}</strong></div>
        </div>

        {/* C. Milk Production */}
        <div className="glass-panel" style={{ padding: '1rem' }}>
          <h4 style={{ marginTop: 0 }}>C. Milk Production</h4>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>Farmer-Reported Production:</div>
          <div>Cow Milk: <strong>{p.daily_cow_milk_litres ?? '—'} L/day</strong> (AM: {p.morning_milk_litres ?? '—'} / PM: {p.evening_milk_litres ?? '—'})</div>
          <div>Buffalo Milk: <strong>{p.daily_buffalo_milk_litres ?? '—'} L/day</strong></div>
          <div>Selling Channel: <strong>{p.milk_selling_channel || '—'}</strong></div>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.5rem', marginBottom: '0.25rem' }}>Measured Milk Fat:</div>
          <div>Cow Fat %: <strong>{p.cow_milk_fat_pct ?? '—'}%</strong> | Buffalo Fat %: <strong>{p.buffalo_milk_fat_pct ?? '—'}%</strong></div>
          <div>Measurement Date &amp; Source: <strong>{p.fat_measurement_date || '—'}</strong> ({p.fat_measurement_source || 'Not Recorded'})</div>
        </div>

        {/* D. Feeding Practices */}
        <div className="glass-panel" style={{ padding: '1rem' }}>
          <h4 style={{ marginTop: 0 }}>D. Feeding Practices</h4>
          <div>Current Feed Brand: <strong>{p.current_feed_brand || '—'}</strong></div>
          <div>Daily Concentrate Qty: <strong>{p.daily_concentrate_kg ?? '—'} kg/day</strong></div>
          <div>Green Fodder: <strong>{p.green_fodder_availability || '—'}</strong> | Dry Fodder: <strong>{p.dry_fodder_availability || '—'}</strong></div>
          <div>Mineral Mixture: <strong>{p.mineral_mixture_usage || '—'}</strong></div>
          <div>Bypass Fat / Protein: <strong>{p.bypass_fat_usage || '—'} / {p.bypass_protein_usage || '—'}</strong></div>
          <div>Monthly Feed Expenditure: <strong>{p.monthly_feed_expenditure !== null && p.monthly_feed_expenditure !== undefined ? `₹${p.monthly_feed_expenditure}` : '—'}</strong></div>
        </div>

        {/* E. Farmer Problems */}
        <div className="glass-panel" style={{ padding: '1rem' }}>
          <h4 style={{ marginTop: 0 }}>E. Farmer Problems</h4>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', marginBottom: '0.5rem' }}>
            {Array.isArray(p.farmer_problems) && p.farmer_problems.length > 0 ? (
              p.farmer_problems.map((prob) => (
                <span key={prob} className="badge badge-warning">{prob}</span>
              ))
            ) : (
              <span className="text-secondary">No problems recorded</span>
            )}
          </div>
          {(p.problems_notes || p.problem_notes) && <div style={{ fontSize: '0.85rem' }}>Notes: {p.problems_notes || p.problem_notes}</div>}
        </div>

        {/* F. Product Interest */}
        <div className="glass-panel" style={{ padding: '1rem' }}>
          <h4 style={{ marginTop: 0 }}>F. Product Interest</h4>
          <div>Products Discussed: <strong>{Array.isArray(p.products_discussed) && p.products_discussed.length ? p.products_discussed.join(', ') : '—'}</strong></div>
          <div>Expected Monthly Req: <strong>{p.expected_monthly_qty ? `${p.expected_monthly_qty} kg` : '—'}</strong></div>
          <div>Purchase Decision-Maker: <strong>{p.decision_maker || '—'}</strong></div>
          <div>Salesperson Remarks: <strong>{p.salesman_remarks || '—'}</strong></div>
          <div>Last Discussion Date: <strong>{p.updated_at ? new Date(p.updated_at).toLocaleDateString() : '—'}</strong></div>
        </div>
      </div>

      {/* Paginated Farmer Visit History */}
      <div className="glass-panel" style={{ padding: '1rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
          <h4 style={{ margin: 0 }}>Farmer Visit History ({visitsData.totalCount})</h4>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <button
              className="btn btn-secondary"
              disabled={visitsPage <= 1 || visitsLoading}
              onClick={() => loadVisits(visitsPage - 1)}
              style={{ padding: '0.25rem 0.5rem' }}
            >
              <ChevronLeft size={15} />
            </button>
            <span style={{ fontSize: '0.85rem' }}>Page {visitsPage} of {totalVisitPages}</span>
            <button
              className="btn btn-secondary"
              disabled={visitsPage >= totalVisitPages || visitsLoading}
              onClick={() => loadVisits(visitsPage + 1)}
              style={{ padding: '0.25rem 0.5rem' }}
            >
              <ChevronRight size={15} />
            </button>
          </div>
        </div>
        {visitsData.rows.length === 0 ? (
          <div className="text-secondary">No visits recorded yet.</div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.88rem' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)', textAlign: 'left' }}>
                  <th style={{ padding: '0.5rem' }}>Date &amp; Time</th>
                  <th style={{ padding: '0.5rem' }}>Salesperson</th>
                  <th style={{ padding: '0.5rem' }}>Purpose / Outcome</th>
                  <th style={{ padding: '0.5rem' }}>Order / Dispatch</th>
                  <th style={{ padding: '0.5rem' }}>Next Follow-up</th>
                  <th style={{ padding: '0.5rem' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {visitsData.rows.map((v) => (
                  <tr key={v.id} style={{ borderBottom: '1px solid var(--border)' }}>
                    <td style={{ padding: '0.5rem' }}>{v.started_at ? new Date(v.started_at).toLocaleString() : '—'}</td>
                    <td style={{ padding: '0.5rem' }}>{v.salespersonName}</td>
                    <td style={{ padding: '0.5rem' }}>{v.outcomes?.purpose || v.status || 'Field Visit'}</td>
                    <td style={{ padding: '0.5rem' }}>
                      {v.linkedRequirement ? (
                        <span>
                          #{String(v.linkedRequirement.id).slice(0, 8)} ({v.linkedRequirement.status})
                          {v.linkedDispatches?.length > 0 ? ` • ${v.linkedDispatches.length} dispatch` : ''}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td style={{ padding: '0.5rem' }}>{v.outcomes?.next_follow_up_date || '—'}</td>
                    <td style={{ padding: '0.5rem' }}>
                      <button className="btn btn-secondary" onClick={() => setSelectedVisit(v)} style={{ padding: '0.2rem 0.5rem', fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                        <Eye size={13} /> Details
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Follow-up Management (reusing public.follow_ups) */}
      <div className="glass-panel" style={{ padding: '1rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.75rem' }}>
          <h4 style={{ margin: 0 }}>Farmer Follow-ups</h4>
          <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
            {['ALL', 'Today', 'Overdue', 'Upcoming', 'Completed'].map((tab) => (
              <button
                key={tab}
                className={`btn ${followUpFilter === tab ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setFollowUpFilter(tab)}
                style={{ padding: '0.25rem 0.65rem', fontSize: '0.78rem' }}
              >
                {tab}
              </button>
            ))}
            <Link to="/follow-ups/new" className="btn btn-secondary" style={{ padding: '0.25rem 0.65rem', fontSize: '0.78rem' }}>
              + Schedule Follow-up
            </Link>
          </div>
        </div>
        {followUps.length === 0 ? (
          <div className="text-secondary">No follow-ups in this category.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
            {followUps.map((f) => (
              <div key={f.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border)', paddingBottom: '0.4rem', fontSize: '0.88rem' }}>
                <div>
                  <strong>{f.due_at ? new Date(f.due_at).toLocaleString() : '—'}</strong> • {f.status} ({f.priority || 'Normal'})
                  {f.notes && <div className="text-secondary" style={{ fontSize: '0.8rem' }}>{f.notes}</div>}
                </div>
                <span className="badge badge-info">{f.category}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Profile Change History */}
      {data.history.length > 0 && (
        <div className="glass-panel" style={{ padding: '1rem' }}>
          <h4 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <History size={16} /> Profile Change History ({data.history.length})
          </h4>
          {data.history.slice(0, 10).map((h) => (
            <div key={h.id} style={{ borderBottom: '1px solid var(--border)', padding: '0.4rem 0', fontSize: '0.82rem' }}>
              <strong>{new Date(h.changed_at).toLocaleString()}</strong> — {h.change_source} ({h.changed_by || 'System'})
            </div>
          ))}
        </div>
      )}

      {/* Visit Detail Modal */}
      {selectedVisit && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div className="glass-panel" style={{ maxWidth: 560, width: '100%', padding: '1.25rem', background: 'var(--bg-surface)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
              <h4 style={{ margin: 0 }}>Visit Details</h4>
              <button className="btn btn-secondary" onClick={() => setSelectedVisit(null)} style={{ padding: '0.25rem' }}><X size={16} /></button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', fontSize: '0.9rem' }}>
              <div>Date &amp; Time: <strong>{selectedVisit.started_at ? new Date(selectedVisit.started_at).toLocaleString() : '—'}</strong></div>
              <div>Salesperson: <strong>{selectedVisit.salespersonName}</strong></div>
              <div>GPS: <strong>{selectedVisit.latitude && selectedVisit.longitude ? `${selectedVisit.latitude}, ${selectedVisit.longitude}` : 'Not Captured'}</strong></div>
              <div>Purpose: <strong>{selectedVisit.outcomes?.purpose || selectedVisit.status || '—'}</strong></div>
              <div>Products Discussed: <strong>{Array.isArray(selectedVisit.outcomes?.products_discussed) ? selectedVisit.outcomes.products_discussed.join(', ') : '—'}</strong></div>
              <div>Farmer Response: <strong>{selectedVisit.outcomes?.farmer_response || '—'}</strong></div>
              <div>Discussion Notes: <strong>{selectedVisit.notes || '—'}</strong></div>
              <div>Next Follow-up: <strong>{selectedVisit.outcomes?.next_follow_up_date || '—'}</strong></div>
            </div>
          </div>
        </div>
      )}

      {/* Classification Rules Modal (Admin) */}
      {configOpen && canEdit && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div className="glass-panel" style={{ maxWidth: 520, width: '100%', padding: '1.25rem', background: 'var(--bg-surface)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
              <h4 style={{ margin: 0 }}>Configure Farm Size Thresholds (Adult Animals)</h4>
              <button className="btn btn-secondary" onClick={() => setConfigOpen(false)} style={{ padding: '0.25rem' }}><X size={16} /></button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {configRules.map((rule, idx) => (
                <div key={rule.id || rule.tier_name} style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr 1fr', gap: '0.5rem', alignItems: 'center' }}>
                  <strong>{rule.tier_name}</strong>
                  <input
                    type="number"
                    placeholder="Min"
                    value={rule.min_adult_animals ?? ''}
                    onChange={(e) => {
                      const next = [...configRules];
                      next[idx] = { ...next[idx], min_adult_animals: e.target.value };
                      setConfigRules(next);
                    }}
                    style={{ padding: '0.4rem', borderRadius: 6, border: '1px solid var(--border)' }}
                  />
                  <input
                    type="number"
                    placeholder="Max (blank = ∞)"
                    value={rule.max_adult_animals ?? ''}
                    onChange={(e) => {
                      const next = [...configRules];
                      next[idx] = { ...next[idx], max_adult_animals: e.target.value };
                      setConfigRules(next);
                    }}
                    style={{ padding: '0.4rem', borderRadius: 6, border: '1px solid var(--border)' }}
                  />
                </div>
              ))}
            </div>
            <div style={{ marginTop: '1rem', display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
              <button className="btn btn-secondary" onClick={() => setConfigOpen(false)}>Cancel</button>
              <button className="btn btn-primary" disabled={configSaving} onClick={handleSaveConfig}>
                {configSaving ? 'Saving...' : 'Save Thresholds'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
