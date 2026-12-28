import React, { useEffect, useState, useMemo, useCallback, useContext } from 'react';
import { Link, useNavigate } from 'react-router-dom';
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
  CheckCircle2,
  AlertTriangle,
  ShieldAlert,
  Settings,
  ArrowRight,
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

const INTEREST_COLORS = {
  Hot: { bg: '#fef2f2', color: '#dc2626', border: '#fecaca' },
  Warm: { bg: '#fffbeb', color: '#d97706', border: '#fde68a' },
  Cold: { bg: '#eff6ff', color: '#2563eb', border: '#bfdbfe' },
  Unrated: { bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' },
};

const fmtNum = (n) => new Intl.NumberFormat('en-IN').format(Number(n) || 0);

export default function FarmerAnalytics() {
  const { userProfile } = useContext(AuthContext);
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [bundle, setBundle] = useState(null);
  const [inactiveDaysThreshold, setInactiveDaysThreshold] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);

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
    let active = true;
    (async () => {
      const data = await fetchFarmerAnalyticsBundle(supabase, {
        userId: userProfile?.id || null,
        isAdmin: userProfile?.role === 'Admin',
      });
      if (!active) return;
      setBundle(data);
      const cfgDays = data.analyticsConfig?.inactive_days_threshold?.days;
      if (cfgDays !== undefined && cfgDays !== null) {
        setInactiveDaysThreshold(String(cfgDays));
      }
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [userProfile?.id, userProfile?.role]);

  const todayYmd = useMemo(() => toIstDateYmd(new Date().toISOString()), []);

  const kpis = useMemo(() => {
    if (!bundle || bundle.dbStatus === 'error') return null;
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
    if (!bundle || bundle.dbStatus === 'error') return [];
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
    const purchase = {
      'New Farmer': 0,
      'Trial Customer': 0,
      'First-Time Buyer': 0,
      'Repeat Buyer': 0,
      'Inactive Customer': 0,
    };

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
          farmerName: prof.crm_parties?.display_name || prof.crm_parties?.legal_or_core_name || prof.farm_name || 'Farmer',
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

  const profileMap = new Map((bundle?.profiles || []).map((p) => [p.party_id, p]));
  const staffMap = new Map((bundle?.staffList || []).map((s) => [s.id, s.display_name || s.email]));
  const totalOppPages = Math.max(1, Math.ceil((bundle?.opportunities?.length || 0) / oppPageSize));
  const pagedOpps = (bundle?.opportunities || []).slice(
    (oppPage - 1) * oppPageSize,
    oppPage * oppPageSize
  );

  const renderDbStatusBadge = () => {
    if (loading || !bundle) {
      return (
        <span className="badge" style={{ background: '#f1f5f9', color: '#475569', border: '1px solid #cbd5e1' }}>
          Verification Pending…
        </span>
      );
    }
    if (bundle.dbStatus === 'ready') {
      return (
        <span className="badge" style={{ background: '#ecfdf5', color: '#047857', border: '1px solid #a7f3d0', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
          <CheckCircle2 size={13} /> Database Ready
        </span>
      );
    }
    if (bundle.dbStatus === 'partial') {
      return (
        <span className="badge" style={{ background: '#fffbeb', color: '#b45309', border: '1px solid #fde68a', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
          <AlertTriangle size={13} /> Partial Availability
        </span>
      );
    }
    return (
      <span className="badge" style={{ background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
        <ShieldAlert size={13} /> Access Error
      </span>
    );
  };

  const KpiCard = ({ label, value, tone = 'neutral', onClick }) => {
    const toneStyles = {
      neutral: { border: '1px solid var(--border)', accent: 'var(--text-primary)' },
      success: { border: '1px solid #a7f3d0', accent: '#047857' },
      warning: { border: '1px solid #fde68a', accent: '#b45309' },
      danger: { border: '1px solid #fecaca', accent: '#dc2626' },
    }[tone];

    return (
      <div
        className="glass-panel"
        onClick={onClick}
        role={onClick ? 'button' : undefined}
        tabIndex={onClick ? 0 : undefined}
        style={{
          padding: '1rem 1.1rem',
          border: toneStyles.border,
          cursor: onClick ? 'pointer' : 'default',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          minHeight: '92px',
          transition: 'transform 0.15s ease',
        }}
      >
        <div style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-secondary)' }}>{label}</div>
        <div style={{ fontSize: '1.55rem', fontWeight: 700, color: toneStyles.accent, marginTop: '0.35rem' }}>
          {loading ? '…' : kpis === null ? '—' : value}
        </div>
      </div>
    );
  };

  return (
    <div className="animate-fade-in" style={{ paddingBottom: '3rem', maxWidth: '100%', overflowX: 'hidden' }}>
      {/* Improved Page Header */}
      <div
        className="page-header"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.85rem',
          padding: '1rem 0',
          borderBottom: '1px solid var(--border)',
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
            <Link to="/customers/farmers" className="btn btn-secondary" style={{ height: 34, padding: '0 0.7rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
              <ArrowLeft size={15} /> Farmer Directory
            </Link>
            <h1 style={{ margin: 0, fontSize: '1.45rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <BarChart3 size={24} color="var(--primary)" /> Dairy Farmer Business Intelligence
            </h1>
            {renderDbStatusBadge()}
          </div>
          <p className="text-secondary" style={{ marginTop: '0.3rem', marginBottom: 0, fontSize: '0.88rem' }}>
            Farmer survey coverage, segmentation, approved product opportunities, sales funnel, and retention.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <button className="btn btn-secondary" onClick={load} style={{ height: 36, display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
            <RefreshCw size={14} /> Refresh
          </button>
          <button className="btn btn-primary" onClick={() => setCreateOpen(true)} style={{ height: 36, display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
            <Plus size={15} /> New Opportunity
          </button>
        </div>
      </div>

      {/* Explicit DB Status / Error Banners (only when partial or error) */}
      {!loading && bundle?.dbStatus === 'partial' && (
        <div className="glass-panel" style={{ padding: '0.9rem 1rem', marginTop: '1rem', background: '#fffbeb', border: '1px solid #f59e0b', color: '#92400e' }}>
          <strong>Partial Availability:</strong> Missing database objects: <code>{bundle.missingDependencies.join(', ')}</code>.
        </div>
      )}
      {!loading && bundle?.dbStatus === 'error' && (
        <div className="glass-panel" style={{ padding: '0.9rem 1rem', marginTop: '1rem', background: '#fef2f2', border: '1px solid #ef4444', color: '#b91c1c' }}>
          <strong>Access Error:</strong> Required data could not be loaded ({bundle.queryErrors.join(' | ')}). Metrics are withheld rather than shown as zero.
        </div>
      )}

      {/* Improved Tabs */}
      <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', margin: '1rem 0 1.25rem', borderBottom: '1px solid var(--border)', paddingBottom: '0.65rem' }}>
        {TABS.map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id)}
              style={{
                padding: '0.45rem 0.9rem',
                borderRadius: 8,
                fontSize: '0.86rem',
                fontWeight: active ? 600 : 500,
                border: active ? '1px solid var(--primary)' : '1px solid var(--border)',
                background: active ? 'var(--primary)' : 'var(--bg-surface)',
                color: active ? '#fff' : 'var(--text-primary)',
                cursor: 'pointer',
              }}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {activeTab === 'overview' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          {/* Grouped KPI Cards */}
          <div>
            <h4 style={{ margin: '0 0 0.6rem', fontSize: '0.9rem', textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-secondary)' }}>
              Farmer Overview
            </h4>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.75rem' }}>
              <KpiCard label="Registered Dairy Farmers" value={fmtNum(kpis?.totalRegisteredFarmers)} onClick={() => navigate('/customers/farmers')} />
              <KpiCard label="Completed Surveys" value={fmtNum(kpis?.completedSurveys)} tone="success" onClick={() => navigate('/customers/farmers/surveys')} />
              <KpiCard label="Incomplete Surveys" value={fmtNum(kpis?.incompleteSurveys)} tone="warning" onClick={() => navigate('/customers/farmers/surveys')} />
              <KpiCard label="New Farmers This Month" value={fmtNum(kpis?.newFarmersThisMonth)} />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1.25rem' }}>
            <div>
              <h4 style={{ margin: '0 0 0.6rem', fontSize: '0.9rem', textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-secondary)' }}>
                Field Activity
              </h4>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.75rem' }}>
                <KpiCard label="Visited This Month" value={fmtNum(kpis?.visitedThisMonth)} />
                <KpiCard label="Upcoming Follow-ups" value={fmtNum(kpis?.upcomingFollowUps)} tone="warning" onClick={() => setActiveTab('followups')} />
                <KpiCard label="Overdue Follow-ups" value={fmtNum(kpis?.overdueFollowUps)} tone="danger" onClick={() => setActiveTab('followups')} />
              </div>
            </div>

            <div>
              <h4 style={{ margin: '0 0 0.6rem', fontSize: '0.9rem', textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-secondary)' }}>
                Sales Performance
              </h4>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.75rem' }}>
                <KpiCard label="Farmers with Orders" value={fmtNum(kpis?.farmersWithOrders)} tone="success" onClick={() => setActiveTab('retention')} />
                <KpiCard label="Farmers Without Orders" value={fmtNum(kpis?.farmersWithoutOrders)} />
                <KpiCard
                  label="Actual Dispatched Sales"
                  value={kpis ? `${fmtNum(kpis.totalDispatchedSalesCount)} (${fmtNum(kpis.totalDispatchedSalesQty)} qty)` : '—'}
                  tone="success"
                />
              </div>
            </div>
          </div>

          {!loading && kpis && kpis.totalRegisteredFarmers === 0 && (
            <div className="glass-panel" style={{ padding: '1rem', border: '1px dashed var(--border)', color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
              <strong>No farmer survey records yet:</strong> Database tables are ready and connected, and <code>0</code> dairy farmers have been surveyed so far. Submit a First Visit Farmer Survey from Field Assist to populate live metrics.
            </div>
          )}

          {/* Redesigned Segmentation Panels */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem' }}>
            <div className="glass-panel" style={{ padding: '1.1rem' }}>
              <h4 style={{ margin: '0 0 0.75rem' }}>A. Farm Size Segments</h4>
              {Object.keys(segments.size).length === 0 ? (
                <div className="text-secondary" style={{ fontSize: '0.86rem' }}>No farmers classified yet.</div>
              ) : (
                Object.entries(segments.size).map(([k, v]) => (
                  <div key={k} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.4rem 0', borderBottom: '1px solid var(--border)', fontSize: '0.88rem' }}>
                    <span>{k}</span>
                    <strong>{fmtNum(v)}</strong>
                  </div>
                ))
              )}
            </div>

            <div className="glass-panel" style={{ padding: '1.1rem' }}>
              <h4 style={{ margin: '0 0 0.75rem' }}>B. Sales Interest Segments</h4>
              {Object.entries(segments.interest).map(([k, v]) => {
                const st = INTEREST_COLORS[k] || INTEREST_COLORS.Unrated;
                return (
                  <div key={k} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.4rem 0', borderBottom: '1px solid var(--border)', fontSize: '0.88rem' }}>
                    <span className="badge" style={{ background: st.bg, color: st.color, border: `1px solid ${st.border}` }}>{k}</span>
                    <strong>{fmtNum(v)}</strong>
                  </div>
                );
              })}
            </div>

            <div className="glass-panel" style={{ padding: '1.1rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                <h4 style={{ margin: 0 }}>C. Purchase Activity Segments</h4>
                <button
                  className="btn btn-secondary"
                  onClick={() => setSettingsOpen(true)}
                  title="Configure Inactivity Threshold"
                  style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}
                >
                  <Settings size={13} /> {inactiveDaysThreshold ? `${inactiveDaysThreshold}d` : 'Rules'}
                </button>
              </div>
              {Object.entries(segments.purchase).map(([k, v]) => (
                <div key={k} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.4rem 0', borderBottom: '1px solid var(--border)', fontSize: '0.88rem' }}>
                  <span>{k}</span>
                  <strong>{fmtNum(v)}</strong>
                </div>
              ))}
            </div>
          </div>

          {/* Redesigned 8-Stage Sales Funnel */}
          <div className="glass-panel" style={{ padding: '1.15rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.9rem' }}>
              <h4 style={{ margin: 0 }}>8-Stage Farmer Sales Funnel (Unique Farmers)</h4>
              <span className="text-secondary" style={{ fontSize: '0.78rem' }}>
                Booked Orders and Goods Dispatched are tracked separately
              </span>
            </div>
            <div style={{ display: 'flex', gap: '0.65rem', overflowX: 'auto', paddingBottom: '0.4rem' }}>
              {funnel.map((s, idx) => {
                const prevCount = idx > 0 ? funnel[idx - 1].count : s.count;
                const convLabel =
                  idx === 0
                    ? s.count > 0
                      ? '100% base'
                      : '—'
                    : prevCount > 0
                    ? `${s.conversionPct}% from prev`
                    : '—';
                return (
                  <div
                    key={s.stage}
                    style={{
                      minWidth: 145,
                      flex: '1 0 145px',
                      border: '1px solid var(--border)',
                      borderRadius: 10,
                      padding: '0.8rem',
                      background: 'var(--bg-base)',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                      <span>Stage {idx + 1}</span>
                      {idx < funnel.length - 1 && <ArrowRight size={12} />}
                    </div>
                    <div style={{ fontSize: '0.82rem', fontWeight: 600, marginTop: '0.3rem', minHeight: '2.2em' }}>{s.stage}</div>
                    <div style={{ fontSize: '1.4rem', fontWeight: 700, marginTop: '0.35rem' }}>{fmtNum(s.count)}</div>
                    <div style={{ fontSize: '0.74rem', color: 'var(--primary)', marginTop: '0.2rem' }}>{convLabel}</div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'opportunities' && (
        <div className="glass-panel" style={{ padding: '1rem', overflowX: 'auto' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.75rem', alignItems: 'center' }}>
            <h4 style={{ margin: 0 }}>Farmer Product Opportunities ({fmtNum(bundle?.opportunities?.length || 0)})</h4>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <button className="btn btn-secondary" disabled={oppPage <= 1} onClick={() => setOppPage(oppPage - 1)}><ChevronLeft size={15} /></button>
              <span style={{ fontSize: '0.85rem' }}>Page {oppPage} of {totalOppPages}</span>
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
                        {p.crm_parties?.display_name || p.crm_parties?.legal_or_core_name || p.farm_name || 'Farmer'}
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
          <h4 style={{ marginTop: 0 }}>Priority-Based Farmer Follow-ups ({fmtNum(priorityFollowUps.length)})</h4>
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
              {(bundle?.staffList || []).map((s) => <option key={s.id} value={s.id}>{s.display_name || s.email}</option>)}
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
              {retentionRows.length === 0 && (
                <tr><td colSpan={6} style={{ padding: '1rem' }}>No farmer retention records yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Inactivity Threshold Settings Modal */}
      {settingsOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div className="glass-panel" style={{ maxWidth: 420, width: '100%', padding: '1.25rem', background: 'var(--bg-surface)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
              <h4 style={{ margin: 0 }}>Purchase Inactivity Threshold</h4>
              <button className="btn btn-secondary" onClick={() => setSettingsOpen(false)} style={{ padding: '0.25rem' }}><X size={16} /></button>
            </div>
            <p className="text-secondary" style={{ fontSize: '0.84rem' }}>
              Set an approved inactivity window (in days) to classify Repeat/First-Time buyers as Inactive. Leave blank to disable automatic inactivity classification.
            </p>
            <input
              type="number"
              min="1"
              placeholder="e.g. 90 days (optional)"
              value={inactiveDaysThreshold}
              onChange={(e) => setInactiveDaysThreshold(e.target.value)}
              style={{ width: '100%', padding: '0.5rem', borderRadius: 6, border: '1px solid var(--border)' }}
            />
            <div style={{ marginTop: '0.85rem', display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
              <button className="btn btn-secondary" onClick={() => { setInactiveDaysThreshold(''); setSettingsOpen(false); }}>Clear</button>
              <button className="btn btn-primary" onClick={() => setSettingsOpen(false)}>Apply</button>
            </div>
          </div>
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
                {(bundle?.profiles || []).map((p) => (
                  <option key={p.party_id} value={p.party_id}>
                    {p.crm_parties?.display_name || p.crm_parties?.legal_or_core_name || p.farm_name} ({p.village || '—'})
                  </option>
                ))}
              </select>
              <select value={newOpp.productId} onChange={(e) => setNewOpp((p) => ({ ...p, productId: e.target.value }))} style={{ padding: '0.45rem' }}>
                <option value="">-- Select Approved Shubh Labh Product --</option>
                {(bundle?.products || []).map((prod) => (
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
