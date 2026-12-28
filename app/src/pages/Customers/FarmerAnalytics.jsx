import React, { useEffect, useState, useMemo, useCallback, useContext } from 'react';
import { Link } from 'react-router-dom';
import {
  BarChart3,
  ArrowLeft,
  Plus,
  RefreshCw,
  Phone,
  MessageSquare,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { AuthContext } from '../../AuthContext';
import {
  OPPORTUNITY_STATUSES,
  classifyPurchaseActivity,
  computeFarmerKPIs,
  computeFarmerSalesFunnel,
  classifyFollowUpPriority,
  computeSalespersonPerformance,
  computeFarmerRetention,
  createFarmerOpportunity,
  updateFarmerOpportunityStatus,
  fetchFarmerAnalyticsBundle,
} from '../../lib/farmerAnalytics';
import { buildTelLink, buildWhatsAppLink, toIstDateYmd } from '../../lib/communicationHub';

const TABS = [
  { id: 'overview', label: 'Business Intelligence & Funnel' },
  { id: 'opportunities', label: 'Product Opportunities' },
  { id: 'followups', label: 'Priority Follow-ups' },
  { id: 'salespeople', label: 'Salesperson Performance' },
  { id: 'retention', label: 'Farmer Retention' },
];

export default function FarmerAnalytics() {
  const { userProfile } = useContext(AuthContext);
  const [activeTab, setActiveTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [bundle, setBundle] = useState(null);
  const [inactiveDaysThreshold, setInactiveDaysThreshold] = useState('');

  // Opportunity pagination & modals
  const [oppPage, setOppPage] = useState(1);
  const oppPageSize = 15;
  const [createOpen, setCreateOpen] = useState(false);
  const [newOpp, setNewOpp] = useState({
    partyId: '',
    productId: '',
    expectedMonthlyRequirementKg: '',
    interestLevel: 'Warm',
    nextFollowUpDate: '',
    notes: '',
  });
  const [oppError, setOppError] = useState('');
  const [lostModal, setLostModal] = useState(null);
  const [lostReason, setLostReason] = useState('');

  // Salesperson report filters
  const [perfPreset, setPerfPreset] = useState('month');
  const [perfFilters, setPerfFilters] = useState({
    startYmd: '',
    endYmd: '',
    salespersonId: 'ALL',
    territory: '',
    village: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    const data = await fetchFarmerAnalyticsBundle(supabase, {
      userId: userProfile?.id || null,
      isAdmin: userProfile?.role === 'Admin',
    });
    setBundle(data);
    const cfgDays = data.analyticsConfig?.inactive_days_threshold?.days;
    if (cfgDays !== undefined && cfgDays !== null) {
      setInactiveDaysThreshold(String(cfgDays));
    }
    setLoading(false);
  }, [userProfile?.id, userProfile?.role]);

  useEffect(() => {
    load();
  }, [load]);

  const todayYmd = useMemo(() => toIstDateYmd(new Date().toISOString()), []);

  const kpis = useMemo(() => {
    if (!bundle) return null;
    return computeFarmerKPIs({
      profiles: bundle.profiles,
      visits: bundle.visits,
      followUps: bundle.followUps,
      requirements: bundle.requirements,
      dispatches: bundle.dispatches,
      todayYmd,
    });
  }, [bundle, todayYmd]);

  const funnel = useMemo(() => {
    if (!bundle) return [];
    return computeFarmerSalesFunnel({
      profiles: bundle.profiles,
      visits: bundle.visits,
      requirements: bundle.requirements,
      opportunities: bundle.opportunities,
      dispatches: bundle.dispatches,
    });
  }, [bundle]);

  const segments = useMemo(() => {
    if (!bundle) return { size: {}, interest: {}, purchase: {} };
    const size = {};
    const interest = { Hot: 0, Warm: 0, Cold: 0, Unrated: 0 };
    const purchase = {};

    const dispByParty = new Map();
    const reqToParty = new Map(bundle.requirements.map((r) => [r.id, r.party_id]));
    for (const d of bundle.dispatches) {
      const pid = reqToParty.get(d.requirement_id);
      if (!pid) continue;
      if (!dispByParty.has(pid)) dispByParty.set(pid, []);
      dispByParty.get(pid).push(d);
    }

    const oppByParty = new Map();
    for (const o of bundle.opportunities) {
      if (!oppByParty.has(o.party_id)) oppByParty.set(o.party_id, []);
      oppByParty.get(o.party_id).push(o);
    }

    for (const p of bundle.profiles) {
      const tier = bundle.classifyFarmerTier(p) || 'Not Configured';
      size[tier] = (size[tier] || 0) + 1;

      const il = p.interest_level || 'Unrated';
      interest[il] = (interest[il] || 0) + 1;

      const pur = classifyPurchaseActivity({
        dispatches: dispByParty.get(p.party_id) || [],
        opportunities: oppByParty.get(p.party_id) || [],
        inactiveDaysThreshold: inactiveDaysThreshold === '' ? null : Number(inactiveDaysThreshold),
      });
      purchase[pur] = (purchase[pur] || 0) + 1;
    }
    return { size, interest, purchase };
  }, [bundle, inactiveDaysThreshold]);

  const priorityFollowUps = useMemo(() => {
    if (!bundle) return [];
    const profileByParty = new Map(bundle.profiles.map((p) => [p.party_id, p]));
    const oppByParty = new Map();
    for (const o of bundle.opportunities) {
      if (!oppByParty.has(o.party_id)) oppByParty.set(o.party_id, []);
      oppByParty.get(o.party_id).push(o);
    }

    const weight = { High: 1, Medium: 2, Normal: 3 };
    return bundle.followUps
      .filter((f) => profileByParty.has(f.party_id) && f.status !== 'Completed')
      .map((f) => {
        const prof = profileByParty.get(f.party_id);
        const priority = classifyFollowUpPriority({
          profile: prof,
          opportunities: oppByParty.get(f.party_id) || [],
        });
        return {
          ...f,
          priorityTier: priority,
          farmerName: prof.crm_parties?.contact_name || prof.crm_parties?.firm_name || 'Farmer',
          mobile: prof.crm_parties?.mobile || '',
          village: prof.village || prof.crm_parties?.city || '',
        };
      })
      .sort((a, b) => (weight[a.priorityTier] || 9) - (weight[b.priorityTier] || 9));
  }, [bundle]);

  const perfRows = useMemo(() => {
    if (!bundle) return [];
    let startYmd = perfFilters.startYmd;
    let endYmd = perfFilters.endYmd;
    if (perfPreset === 'today') {
      startYmd = todayYmd;
      endYmd = todayYmd;
    } else if (perfPreset === 'week') {
      const d = new Date();
      d.setDate(d.getDate() - 7);
      startYmd = toIstDateYmd(d.toISOString());
      endYmd = todayYmd;
    } else if (perfPreset === 'month') {
      startYmd = `${todayYmd.slice(0, 7)}-01`;
      endYmd = todayYmd;
    }
    return computeSalespersonPerformance({
      staffList: bundle.staffList,
      profiles: bundle.profiles,
      visits: bundle.visits,
      followUps: bundle.followUps,
      opportunities: bundle.opportunities,
      requirements: bundle.requirements,
      dispatches: bundle.dispatches,
      filters: { ...perfFilters, startYmd, endYmd },
    });
  }, [bundle, perfPreset, perfFilters, todayYmd]);

  const retentionRows = useMemo(() => {
    if (!bundle) return [];
    return computeFarmerRetention({
      profiles: bundle.profiles,
      requirements: bundle.requirements,
      dispatches: bundle.dispatches,
    });
  }, [bundle]);

  const handleCreateOpp = async () => {
    setOppError('');
    const prod = (bundle?.products || []).find((p) => p.id === newOpp.productId);
    const prof = (bundle?.profiles || []).find((p) => p.party_id === newOpp.partyId);
    const res = await createFarmerOpportunity(supabase, {
      partyId: newOpp.partyId,
      farmerProfileId: prof?.id || null,
      productId: prod?.id || null,
      productName: prod?.name || '',
      expectedMonthlyRequirementKg: newOpp.expectedMonthlyRequirementKg,
      interestLevel: newOpp.interestLevel,
      nextFollowUpDate: newOpp.nextFollowUpDate,
      notes: newOpp.notes,
      userId: userProfile?.id || null,
    });
    if (!res.saved) {
      setOppError(res.error);
      return;
    }
    setCreateOpen(false);
    setNewOpp({
      partyId: '',
      productId: '',
      expectedMonthlyRequirementKg: '',
      interestLevel: 'Warm',
      nextFollowUpDate: '',
      notes: '',
    });
    await load();
  };

  const handleStatusChange = async (oppId, status) => {
    if (status === 'Lost') {
      setLostModal({ id: oppId });
      setLostReason('');
      return;
    }
    const res = await updateFarmerOpportunityStatus(supabase, { id: oppId, status });
    if (!res.saved) alert(res.error);
    else await load();
  };

  const confirmLost = async () => {
    if (!lostModal) return;
    const res = await updateFarmerOpportunityStatus(supabase, {
      id: lostModal.id,
      status: 'Lost',
      lossReason: lostReason,
    });
    if (!res.saved) {
      alert(res.error);
      return;
    }
    setLostModal(null);
    await load();
  };

  if (loading || !bundle) {
    return <div className="glass-panel" style={{ padding: '2rem' }}>Loading Dairy Farmer Business Intelligence...</div>;
  }

  const profileMap = new Map(bundle.profiles.map((p) => [p.party_id, p]));
  const staffMap = new Map(bundle.staffList.map((s) => [s.id, s.display_name || s.email]));
  const totalOppPages = Math.max(1, Math.ceil(bundle.opportunities.length / oppPageSize));
  const pagedOpps = bundle.opportunities.slice((oppPage - 1) * oppPageSize, oppPage * oppPageSize);

  return (
    <div className="animate-fade-in" style={{ paddingBottom: '3rem' }}>
      <div className="page-header" style={{ flexWrap: 'wrap', gap: '1rem', padding: '1rem 0', borderBottom: '1px solid var(--border)' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <Link to="/customers/farmers" className="btn btn-secondary" style={{ padding: '0.35rem 0.65rem' }}>
              <ArrowLeft size={16} /> Farmer Directory
            </Link>
            <h1 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <BarChart3 size={26} /> Dairy Farmer Business Intelligence
            </h1>
          </div>
          <p className="text-secondary" style={{ marginTop: '0.25rem' }}>
            Farmer KPIs, segmentation, approved product opportunities, sales funnel, and retention.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button className="btn btn-secondary" onClick={load}><RefreshCw size={14} /> Refresh</button>
          <button className="btn btn-primary" onClick={() => setCreateOpen(true)}><Plus size={15} /> New Opportunity</button>
        </div>
      </div>

      {bundle.notProvisioned && (
        <div className="glass-panel" style={{ padding: '1rem', marginTop: '1rem', background: '#fffbeb', border: '1px solid #f59e0b' }}>
          Proposals <code>268</code> / <code>269</code> have not been applied to production yet. Metrics below reflect currently accessible tables.
        </div>
      )}

      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', margin: '1rem 0' }}>
        {TABS.map((t) => (
          <button
            key={t.id}
            className={`btn ${activeTab === t.id ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setActiveTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {activeTab === 'overview' && kpis && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))', gap: '0.75rem' }}>
            {[
              ['Registered Dairy Farmers', kpis.totalRegisteredFarmers],
              ['Completed Surveys', kpis.completedSurveys],
              ['Incomplete Surveys', kpis.incompleteSurveys],
              ['New Farmers This Month', kpis.newFarmersThisMonth],
              ['Visited This Month', kpis.visitedThisMonth],
              ['Upcoming Follow-ups', kpis.upcomingFollowUps],
              ['Overdue Follow-ups', kpis.overdueFollowUps],
              ['Farmers with Orders', kpis.farmersWithOrders],
              ['Farmers Without Orders', kpis.farmersWithoutOrders],
              ['Actual Dispatched Sales', `${kpis.totalDispatchedSalesCount} (${kpis.totalDispatchedSalesQty} qty)`],
            ].map(([label, val]) => (
              <div key={label} className="glass-panel" style={{ padding: '0.9rem' }}>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{label}</div>
                <div style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: '0.25rem' }}>{val}</div>
              </div>
            ))}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem' }}>
            <div className="glass-panel" style={{ padding: '1rem' }}>
              <h4 style={{ marginTop: 0 }}>A. Farm Size Segments</h4>
              {Object.entries(segments.size).map(([k, v]) => (
                <div key={k} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.25rem 0' }}>
                  <span>{k}</span><strong>{v}</strong>
                </div>
              ))}
            </div>
            <div className="glass-panel" style={{ padding: '1rem' }}>
              <h4 style={{ marginTop: 0 }}>B. Sales Interest Segments</h4>
              {Object.entries(segments.interest).map(([k, v]) => (
                <div key={k} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.25rem 0' }}>
                  <span>{k}</span><strong>{v}</strong>
                </div>
              ))}
            </div>
            <div className="glass-panel" style={{ padding: '1rem' }}>
              <h4 style={{ marginTop: 0 }}>C. Purchase Activity Segments</h4>
              <div style={{ marginBottom: '0.5rem', display: 'flex', gap: '0.4rem', alignItems: 'center', fontSize: '0.78rem' }}>
                <span>Inactivity Threshold (days):</span>
                <input
                  type="number"
                  placeholder="Optional"
                  value={inactiveDaysThreshold}
                  onChange={(e) => setInactiveDaysThreshold(e.target.value)}
                  style={{ width: 80, padding: '0.25rem', borderRadius: 4, border: '1px solid var(--border)' }}
                />
              </div>
              {Object.entries(segments.purchase).map(([k, v]) => (
                <div key={k} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.25rem 0' }}>
                  <span>{k}</span><strong>{v}</strong>
                </div>
              ))}
            </div>
          </div>

          <div className="glass-panel" style={{ padding: '1rem' }}>
            <h4 style={{ marginTop: 0 }}>8-Stage Farmer Sales Funnel (Unique Farmers)</h4>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.6rem' }}>
              {funnel.map((s) => (
                <div key={s.stage} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '0.7rem' }}>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{s.stage}</div>
                  <div style={{ fontSize: '1.25rem', fontWeight: 700 }}>{s.count}</div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--primary)' }}>{s.conversionPct}% conv.</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'opportunities' && (
        <div className="glass-panel" style={{ padding: '1rem', overflowX: 'auto' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
            <h4 style={{ margin: 0 }}>Farmer Product Opportunities ({bundle.opportunities.length})</h4>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <button className="btn btn-secondary" disabled={oppPage <= 1} onClick={() => setOppPage(oppPage - 1)}><ChevronLeft size={15} /></button>
              <span>Page {oppPage} of {totalOppPages}</span>
              <button className="btn btn-secondary" disabled={oppPage >= totalOppPages} onClick={() => setOppPage(oppPage + 1)}><ChevronRight size={15} /></button>
            </div>
          </div>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.86rem' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border)', textAlign: 'left' }}>
                <th style={{ padding: '0.5rem' }}>Farmer &amp; Village</th>
                <th style={{ padding: '0.5rem' }}>Animals / Feed</th>
                <th style={{ padding: '0.5rem' }}>Main Problem</th>
                <th style={{ padding: '0.5rem' }}>Product &amp; Req (kg)</th>
                <th style={{ padding: '0.5rem' }}>Salesperson</th>
                <th style={{ padding: '0.5rem' }}>Next Follow-up</th>
                <th style={{ padding: '0.5rem' }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {pagedOpps.map((o) => {
                const p = profileMap.get(o.party_id) || {};
                const animals = (Number(p.total_adult_cows) || 0) + (Number(p.total_adult_buffaloes) || 0);
                return (
                  <tr key={o.id} style={{ borderBottom: '1px solid var(--border)' }}>
                    <td style={{ padding: '0.5rem' }}>
                      <Link to={`/customers/${o.party_id}`} style={{ fontWeight: 600, color: 'var(--primary)' }}>
                        {p.crm_parties?.contact_name || p.crm_parties?.firm_name || 'Farmer'}
                      </Link>
                      <div className="text-secondary" style={{ fontSize: '0.78rem' }}>{p.village || '—'}</div>
                    </td>
                    <td style={{ padding: '0.5rem' }}>{animals} • {p.current_feed_brand || '—'}</td>
                    <td style={{ padding: '0.5rem' }}>{Array.isArray(p.farmer_problems) && p.farmer_problems[0] ? p.farmer_problems[0] : '—'}</td>
                    <td style={{ padding: '0.5rem' }}>{o.product_name} ({o.expected_monthly_requirement_kg ?? '—'} kg)</td>
                    <td style={{ padding: '0.5rem' }}>{staffMap.get(o.assigned_salesperson_id) || 'Unassigned'}</td>
                    <td style={{ padding: '0.5rem' }}>{o.next_follow_up_date || '—'}</td>
                    <td style={{ padding: '0.5rem' }}>
                      <select
                        value={o.status}
                        onChange={(e) => handleStatusChange(o.id, e.target.value)}
                        style={{ padding: '0.3rem', borderRadius: 4, border: '1px solid var(--border)' }}
                      >
                        {OPPORTUNITY_STATUSES.map((st) => (
                          <option key={st} value={st}>{st}</option>
                        ))}
                      </select>
                      {o.loss_reason && <div style={{ fontSize: '0.75rem', color: '#b91c1c' }}>Reason: {o.loss_reason}</div>}
                    </td>
                  </tr>
                );
              })}
              {pagedOpps.length === 0 && (
                <tr><td colSpan={7} style={{ padding: '1rem' }}>No farmer product opportunities created yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {activeTab === 'followups' && (
        <div className="glass-panel" style={{ padding: '1rem' }}>
          <h4 style={{ marginTop: 0 }}>Priority-Based Farmer Follow-ups ({priorityFollowUps.length})</h4>
          {priorityFollowUps.map((f) => {
            const tel = buildTelLink(f.mobile);
            const wa = buildWhatsAppLink(f.mobile, `Namaste ${f.farmerName}`);
            return (
              <div key={f.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border)', padding: '0.55rem 0', flexWrap: 'wrap', gap: '0.5rem' }}>
                <div>
                  <span className={`badge ${f.priorityTier === 'High' ? 'badge-danger' : f.priorityTier === 'Medium' ? 'badge-warning' : 'badge-info'}`}>{f.priorityTier}</span>{' '}
                  <Link to={`/customers/${f.party_id}`} style={{ fontWeight: 600, color: 'var(--primary)' }}>{f.farmerName}</Link>{' '}
                  <span className="text-secondary">({f.village || '—'}) • Due {f.due_at ? new Date(f.due_at).toLocaleDateString() : '—'}</span>
                </div>
                <div style={{ display: 'flex', gap: '0.4rem' }}>
                  {tel && <a href={tel} className="btn btn-secondary" style={{ padding: '0.25rem 0.55rem', fontSize: '0.78rem' }}><Phone size={13} /> Call</a>}
                  {wa && <a href={wa} target="_blank" rel="noreferrer" className="btn btn-secondary" style={{ padding: '0.25rem 0.55rem', fontSize: '0.78rem' }}><MessageSquare size={13} /> WhatsApp</a>}
                </div>
              </div>
            );
          })}
          {priorityFollowUps.length === 0 && <div className="text-secondary">No pending farmer follow-ups.</div>}
        </div>
      )}

      {activeTab === 'salespeople' && (
        <div className="glass-panel" style={{ padding: '1rem', overflowX: 'auto' }}>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.9rem' }}>
            {['today', 'week', 'month', 'custom'].map((p) => (
              <button key={p} className={`btn ${perfPreset === p ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setPerfPreset(p)}>
                {p === 'today' ? 'Today' : p === 'week' ? 'This Week' : p === 'month' ? 'This Month' : 'Custom'}
              </button>
            ))}
            {perfPreset === 'custom' && (
              <>
                <input type="date" value={perfFilters.startYmd} onChange={(e) => setPerfFilters((x) => ({ ...x, startYmd: e.target.value }))} />
                <input type="date" value={perfFilters.endYmd} onChange={(e) => setPerfFilters((x) => ({ ...x, endYmd: e.target.value }))} />
              </>
            )}
            <select value={perfFilters.salespersonId} onChange={(e) => setPerfFilters((x) => ({ ...x, salespersonId: e.target.value }))}>
              <option value="ALL">All Salespersons</option>
              {bundle.staffList.map((s) => <option key={s.id} value={s.id}>{s.display_name || s.email}</option>)}
            </select>
            <input type="text" placeholder="Territory..." value={perfFilters.territory} onChange={(e) => setPerfFilters((x) => ({ ...x, territory: e.target.value }))} />
            <input type="text" placeholder="Village..." value={perfFilters.village} onChange={(e) => setPerfFilters((x) => ({ ...x, village: e.target.value }))} />
          </div>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border)', textAlign: 'left' }}>
                <th style={{ padding: '0.45rem' }}>Salesperson</th>
                <th style={{ padding: '0.45rem' }}>Registered</th>
                <th style={{ padding: '0.45rem' }}>1st Visits</th>
                <th style={{ padding: '0.45rem' }}>Total Visits</th>
                <th style={{ padding: '0.45rem' }}>Follow-ups Done</th>
                <th style={{ padding: '0.45rem' }}>Opps Created</th>
                <th style={{ padding: '0.45rem' }}>Trials</th>
                <th style={{ padding: '0.45rem' }}>Orders Booked (Activity)</th>
                <th style={{ padding: '0.45rem' }}>Actual Dispatched</th>
                <th style={{ padding: '0.45rem' }}>Repeat Farmers</th>
              </tr>
            </thead>
            <tbody>
              {perfRows.map((r) => (
                <tr key={r.salespersonId} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td style={{ padding: '0.45rem', fontWeight: 600 }}>{r.salespersonName}</td>
                  <td style={{ padding: '0.45rem' }}>{r.farmersRegistered}</td>
                  <td style={{ padding: '0.45rem' }}>{r.firstVisitsCompleted}</td>
                  <td style={{ padding: '0.45rem' }}>{r.totalFarmerVisits}</td>
                  <td style={{ padding: '0.45rem' }}>{r.followUpsCompleted}</td>
                  <td style={{ padding: '0.45rem' }}>{r.opportunitiesCreated}</td>
                  <td style={{ padding: '0.45rem' }}>{r.trialsProposed}</td>
                  <td style={{ padding: '0.45rem' }}>{r.ordersBooked}</td>
                  <td style={{ padding: '0.45rem', fontWeight: 700, color: '#047857' }}>{r.actualOrdersDispatched}</td>
                  <td style={{ padding: '0.45rem' }}>{r.repeatFarmerOrders}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {activeTab === 'retention' && (
        <div className="glass-panel" style={{ padding: '1rem', overflowX: 'auto' }}>
          <h4 style={{ marginTop: 0 }}>Farmer Repeat-Purchase &amp; Retention Monitoring</h4>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.86rem' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border)', textAlign: 'left' }}>
                <th style={{ padding: '0.45rem' }}>Farmer</th>
                <th style={{ padding: '0.45rem' }}>Village</th>
                <th style={{ padding: '0.45rem' }}>Last Order Date</th>
                <th style={{ padding: '0.45rem' }}>Last Dispatched Qty</th>
                <th style={{ padding: '0.45rem' }}>Purchase Pattern</th>
                <th style={{ padding: '0.45rem' }}>Staff Follow-up Date</th>
              </tr>
            </thead>
            <tbody>
              {retentionRows.slice(0, 50).map((r) => (
                <tr key={r.partyId} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td style={{ padding: '0.45rem' }}>
                    <Link to={`/customers/${r.partyId}`} style={{ fontWeight: 600, color: 'var(--primary)' }}>{r.farmerName}</Link>
                  </td>
                  <td style={{ padding: '0.45rem' }}>{r.village || '—'}</td>
                  <td style={{ padding: '0.45rem' }}>{r.lastOrderDate ? new Date(r.lastOrderDate).toLocaleDateString() : '—'}</td>
                  <td style={{ padding: '0.45rem' }}>{r.lastDispatchedQty ?? '—'}</td>
                  <td style={{ padding: '0.45rem' }}>{r.purchasePattern}</td>
                  <td style={{ padding: '0.45rem' }}>{r.nextFollowUpDate || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {createOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div className="glass-panel" style={{ maxWidth: 480, width: '100%', padding: '1.25rem', background: 'var(--bg-surface)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
              <h4 style={{ margin: 0 }}>Create Farmer Product Opportunity</h4>
              <button className="btn btn-secondary" onClick={() => setCreateOpen(false)} style={{ padding: '0.25rem' }}><X size={16} /></button>
            </div>
            {oppError && <div style={{ color: '#b91c1c', marginBottom: '0.5rem' }}>{oppError}</div>}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              <select value={newOpp.partyId} onChange={(e) => setNewOpp((p) => ({ ...p, partyId: e.target.value }))} style={{ padding: '0.45rem' }}>
                <option value="">-- Select Registered Farmer --</option>
                {bundle.profiles.map((p) => (
                  <option key={p.party_id} value={p.party_id}>
                    {p.crm_parties?.contact_name || p.crm_parties?.firm_name} ({p.village || '—'})
                  </option>
                ))}
              </select>
              <select value={newOpp.productId} onChange={(e) => setNewOpp((p) => ({ ...p, productId: e.target.value }))} style={{ padding: '0.45rem' }}>
                <option value="">-- Select Approved Shubh Labh Product --</option>
                {bundle.products.map((prod) => (
                  <option key={prod.id} value={prod.id}>{prod.name}</option>
                ))}
              </select>
              <input type="number" placeholder="Expected Monthly Requirement (kg)" value={newOpp.expectedMonthlyRequirementKg} onChange={(e) => setNewOpp((p) => ({ ...p, expectedMonthlyRequirementKg: e.target.value }))} style={{ padding: '0.45rem' }} />
              <select value={newOpp.interestLevel} onChange={(e) => setNewOpp((p) => ({ ...p, interestLevel: e.target.value }))} style={{ padding: '0.45rem' }}>
                <option value="Hot">Hot</option>
                <option value="Warm">Warm</option>
                <option value="Cold">Cold</option>
              </select>
              <input type="date" value={newOpp.nextFollowUpDate} onChange={(e) => setNewOpp((p) => ({ ...p, nextFollowUpDate: e.target.value }))} style={{ padding: '0.45rem' }} />
              <textarea rows={2} placeholder="Notes..." value={newOpp.notes} onChange={(e) => setNewOpp((p) => ({ ...p, notes: e.target.value }))} style={{ padding: '0.45rem' }} />
              <button className="btn btn-primary" onClick={handleCreateOpp}>Save Opportunity</button>
            </div>
          </div>
        </div>
      )}

      {lostModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div className="glass-panel" style={{ maxWidth: 420, width: '100%', padding: '1.25rem', background: 'var(--bg-surface)' }}>
            <h4 style={{ marginTop: 0 }}>Reason for Marking Opportunity Lost</h4>
            <textarea rows={3} placeholder="Enter loss reason..." value={lostReason} onChange={(e) => setLostReason(e.target.value)} style={{ width: '100%', padding: '0.45rem' }} />
            <div style={{ marginTop: '0.75rem', display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
              <button className="btn btn-secondary" onClick={() => setLostModal(null)}>Cancel</button>
              <button className="btn btn-primary" onClick={confirmLost}>Confirm Lost</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
