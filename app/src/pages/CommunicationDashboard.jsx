import React, { useState, useEffect, useContext, useMemo, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { AuthContext } from '../AuthContext';
import {
  PhoneCall,
  PhoneIncoming,
  PhoneOutgoing,
  PhoneMissed,
  Clock,
  Users,
  UserX,
  RefreshCw,
  Search,
  X,
  ChevronRight,
  ChevronDown,
  Activity,
  Phone,
  MessageCircle,
  FileEdit,
  UserPlus,
  CalendarClock,
  BarChart3,
  AlertTriangle,
  CheckCircle2,
  TrendingUp,
} from 'lucide-react';
import {
  buildTelLink,
  buildWhatsAppLink,
  toIstDateYmd,
  getEquivalentPreviousRange,
  computePctDelta,
  computeHourlyActivity,
  computeStaffPerformance,
  partitionFollowUps,
  findPhoneMatches,
} from '../lib/communicationHub';
import FollowUpDesk from '../components/communication/FollowUpDesk';
import LogInteractionForm from '../components/communication/LogInteractionForm';
import HourlyActivityChart from '../components/communication/HourlyActivityChart';
import StaffPerformanceCard from '../components/communication/StaffPerformanceCard';
import SalesIntelligenceTab from '../components/communication/SalesIntelligenceTab';

const TABS = [
  { id: 'overview', label: 'Overview', Icon: BarChart3 },
  { id: 'history', label: 'Call History', Icon: PhoneCall },
  { id: 'followups', label: 'Follow-ups', Icon: CalendarClock },
  { id: 'staff', label: 'Staff Performance', Icon: Users },
  { id: 'sales', label: 'Sales Intelligence', Icon: TrendingUp },
];

export default function CommunicationDashboard() {
  const { userProfile } = useContext(AuthContext);

  const [activeTab, setActiveTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [queryError, setQueryError] = useState(null);

  // Global Filters
  const [dateFilter, setDateFilter] = useState('today');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [staffFilter, setStaffFilter] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [directionFilter, setDirectionFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const pageSize = 50;

  // Reference Lists
  const [team, setTeam] = useState([]);
  const [customers, setCustomers] = useState([]);

  // Call Data States
  const [groups, setGroups] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [summary, setSummary] = useState({
    totalCalls: 0,
    incoming: 0,
    outgoing: 0,
    missed: 0,
    talkSeconds: 0,
    known: 0,
    unknown: 0,
  });
  const [prevSummary, setPrevSummary] = useState(null);

  // Interactions & Follow-ups & Sales Intelligence
  const [interactionsByParty, setInteractionsByParty] = useState({});
  const [followUps, setFollowUps] = useState([]);
  const [completingFollowUpId, setCompletingFollowUpId] = useState(null);
  const [salesIntelData, setSalesIntelData] = useState({
    loading: false,
    callEvents: [],
    interactions: [],
    requirements: [],
    dispatches: [],
    tallyTxns: [],
  });

  // UX States
  const [expandedRows, setExpandedRows] = useState({});
  const [preselectedCustomerId, setPreselectedCustomerId] = useState('');
  const [identifyModal, setIdentifyModal] = useState({
    open: false,
    phone: '',
    displayPhone: '',
    partyName: '',
    partyId: '',
    customerSearch: '',
  });
  const [identifying, setIdentifying] = useState(false);

  const getDateRange = useCallback(() => {
    const now = new Date();
    let start = new Date(now);
    let end = new Date(now);
    start.setHours(0, 0, 0, 0);
    end.setHours(23, 59, 59, 999);

    if (dateFilter === 'yesterday') {
      start.setDate(start.getDate() - 1);
      end.setDate(end.getDate() - 1);
    } else if (dateFilter === 'week') {
      const day = start.getDay() || 7;
      start.setDate(start.getDate() - day + 1);
    } else if (dateFilter === 'month') {
      start.setDate(1);
    } else if (dateFilter === 'custom') {
      if (customStart) start = new Date(`${customStart}T00:00:00`);
      if (customEnd) end = new Date(`${customEnd}T23:59:59`);
    }
    return { start, end };
  }, [dateFilter, customStart, customEnd]);

  const fetchTeam = async () => {
    const { data } = await supabase
      .from('app_users')
      .select('id, display_name, email, role')
      .eq('is_active', true);
    if (data) setTeam(data);
  };

  const fetchCustomers = async () => {
    const { data } = await supabase
      .from('crm_parties')
      .select('id, display_name, mobile, customer_category, relationship_type, assigned_to')
      .order('display_name');
    if (data) setCustomers(data);
  };

  const fetchSalesIntelligenceData = useCallback(async () => {
    setSalesIntelData((prev) => ({ ...prev, loading: true }));
    try {
      const { start, end } = getDateRange();
      const [callsRes, intsRes, reqsRes, dispRes, tallyRes] = await Promise.all([
        supabase
          .from('crm_call_events')
          .select('id, staff_id, party_id, direction, call_type, duration_seconds, started_at')
          .gte('started_at', start.toISOString())
          .lte('started_at', end.toISOString())
          .limit(2000),
        supabase
          .from('interactions')
          .select('id, party_id, channel, outcome, created_at')
          .gte('created_at', start.toISOString())
          .lte('created_at', end.toISOString())
          .limit(1000),
        supabase
          .from('requirements')
          .select('id, party_id, status, quantity, assigned_to, created_by, created_at')
          .gte('created_at', start.toISOString())
          .lte('created_at', end.toISOString())
          .limit(2000),
        supabase
          .from('requirement_dispatches')
          .select('id, requirement_id, dispatch_date, quantity, return_quantity, status')
          .limit(2000),
        supabase
          .from('tally_transactions')
          .select('id, crm_party_id, voucher_date, amount')
          .order('voucher_date', { ascending: false })
          .limit(2000),
      ]);
      setSalesIntelData({
        loading: false,
        callEvents: callsRes.data || [],
        interactions: intsRes.data || [],
        requirements: reqsRes.data || [],
        dispatches: dispRes.data || [],
        tallyTxns: tallyRes.data || [],
      });
    } catch (err) {
      console.warn('Sales intelligence fetch failed:', err);
      setSalesIntelData((prev) => ({ ...prev, loading: false }));
    }
  }, [getDateRange]);

  const fetchFollowUps = useCallback(async () => {
    try {
      let query = supabase
        .from('follow_ups')
        .select('id, party_id, assigned_to, due_at, follow_up_date, reason, priority, notes, follow_up_type, status, created_at, updated_at, party:crm_parties!party_id(display_name, mobile), assigned_owner:app_users!assigned_to(display_name)')
        .order('follow_up_date', { ascending: true })
        .limit(200);
      if (staffFilter !== 'all') {
        query = query.eq('assigned_to', staffFilter);
      }
      const { data, error } = await query;
      if (!error && data) {
        setFollowUps(data);
      }
    } catch (err) {
      console.warn('Failed to fetch follow-ups:', err);
    }
  }, [staffFilter]);

  const fetchInteractionsForParties = async (partyIds) => {
    if (!partyIds || partyIds.length === 0) {
      setInteractionsByParty({});
      return;
    }
    try {
      const { data, error } = await supabase
        .from('interactions')
        .select('id, party_id, channel, outcome, note, created_at, created_by')
        .in('party_id', partyIds)
        .order('created_at', { ascending: false })
        .limit(300);

      if (!error && data) {
        const grouped = {};
        for (const item of data) {
          if (!grouped[item.party_id]) grouped[item.party_id] = [];
          grouped[item.party_id].push(item);
        }
        setInteractionsByParty(grouped);
      }
    } catch (err) {
      console.warn('Failed to fetch interactions:', err);
    }
  };

  const fetchData = useCallback(async () => {
    setLoading(true);
    setQueryError(null);
    try {
      const { start, end } = getDateRange();
      const { prevStart, prevEnd } = getEquivalentPreviousRange(start, end);

      const [currRes, prevRes] = await Promise.all([
        supabase.rpc('get_communication_dashboard_grouped', {
          p_start_date: start.toISOString(),
          p_end_date: end.toISOString(),
          p_staff_id: staffFilter === 'all' ? null : staffFilter,
          p_search: searchTerm || null,
          p_sort_key: 'started_at',
          p_sort_direction: 'desc',
          p_limit: pageSize,
          p_offset: (page - 1) * pageSize,
        }),
        supabase.rpc('get_communication_dashboard_grouped', {
          p_start_date: prevStart.toISOString(),
          p_end_date: prevEnd.toISOString(),
          p_staff_id: staffFilter === 'all' ? null : staffFilter,
          p_search: searchTerm || null,
          p_sort_key: 'started_at',
          p_sort_direction: 'desc',
          p_limit: 1,
          p_offset: 0,
        }),
      ]);

      if (currRes.error) throw currRes.error;
      const rows = currRes.data || [];
      setGroups(rows);

      if (rows.length > 0) {
        setTotalCount(Number(rows[0].total_group_count) || 0);
        setSummary({
          totalCalls: Number(rows[0].grand_total_calls) || 0,
          incoming: Number(rows[0].grand_incoming) || 0,
          outgoing: Number(rows[0].grand_outgoing) || 0,
          missed: Number(rows[0].grand_missed) || 0,
          talkSeconds: Number(rows[0].grand_talk_seconds) || 0,
          known: Number(rows[0].grand_known) || 0,
          unknown: Number(rows[0].grand_unknown) || 0,
        });
        const partyIds = [...new Set(rows.map((r) => r.party_id).filter(Boolean))];
        fetchInteractionsForParties(partyIds);
      } else {
        setTotalCount(0);
        setSummary({ totalCalls: 0, incoming: 0, outgoing: 0, missed: 0, talkSeconds: 0, known: 0, unknown: 0 });
        setInteractionsByParty({});
      }

      if (!prevRes.error && prevRes.data && prevRes.data.length > 0) {
        const p0 = prevRes.data[0];
        setPrevSummary({
          totalCalls: Number(p0.grand_total_calls) || 0,
          incoming: Number(p0.grand_incoming) || 0,
          outgoing: Number(p0.grand_outgoing) || 0,
          talkSeconds: Number(p0.grand_talk_seconds) || 0,
          known: Number(p0.grand_known) || 0,
          unknown: Number(p0.grand_unknown) || 0,
        });
      } else {
        setPrevSummary(null);
      }
    } catch (err) {
      console.error(err);
      setQueryError(err.message || 'Communication data could not be loaded.');
      setGroups([]);
    } finally {
      setLoading(false);
    }
  }, [getDateRange, staffFilter, searchTerm, page]);

  useEffect(() => {
    if (userProfile?.role === 'Admin') {
      fetchTeam();
      fetchCustomers();
    }
  }, [userProfile]);

  useEffect(() => {
    if (userProfile?.role === 'Admin') {
      setPage(1);
      setExpandedRows({});
    }
  }, [dateFilter, customStart, customEnd, staffFilter, searchTerm, userProfile]);

  useEffect(() => {
    if (userProfile?.role === 'Admin') {
      fetchData();
      fetchFollowUps();
      if (activeTab === 'sales') {
        fetchSalesIntelligenceData();
      }
    }
  }, [userProfile, fetchData, fetchFollowUps, activeTab, fetchSalesIntelligenceData]);

  const handleRefreshAll = () => {
    fetchData();
    fetchFollowUps();
  };

  const toggleRow = (phone) => {
    setExpandedRows((prev) => ({ ...prev, [phone]: !prev[phone] }));
  };

  const handleSaveInteraction = async ({ partyId, channel, outcome, note, nextFollowUpAt }) => {
    const { error: intErr } = await supabase.from('interactions').insert({
      party_id: partyId,
      channel,
      outcome,
      note,
    });
    if (intErr) throw intErr;

    if (nextFollowUpAt) {
      const dueDateObj = new Date(nextFollowUpAt);
      const ymd = toIstDateYmd(dueDateObj);
      const { error: fuErr } = await supabase.from('follow_ups').insert({
        party_id: partyId,
        assigned_to: userProfile?.id || null,
        due_at: dueDateObj.toISOString(),
        follow_up_date: ymd,
        reason: outcome,
        notes: note,
        follow_up_type: channel,
        priority: 'Normal',
        status: 'Pending',
      });
      if (fuErr) throw fuErr;
    }

    await Promise.all([fetchData(), fetchFollowUps()]);
  };

  const handleCompleteFollowUp = async (item) => {
    setCompletingFollowUpId(item.id);
    try {
      const { error } = await supabase
        .from('follow_ups')
        .update({ status: 'Completed', updated_at: new Date().toISOString() })
        .eq('id', item.id);
      if (error) throw error;
      await fetchFollowUps();
    } catch (err) {
      console.error('Failed to complete follow-up:', err);
    } finally {
      setCompletingFollowUpId(null);
    }
  };

  const handleIdentifySubmit = async (e) => {
    e.preventDefault();
    if (!identifyModal.phone) return;
    if (!identifyModal.partyId && !identifyModal.partyName.trim()) return;
    setIdentifying(true);
    try {
      const { error } = await supabase.rpc('identify_unknown_number', {
        p_norm_phone: identifyModal.phone,
        p_party_id: identifyModal.partyId || null,
        p_party_name: identifyModal.partyId ? null : identifyModal.partyName.trim(),
      });
      if (error) throw error;

      setIdentifyModal({ open: false, phone: '', displayPhone: '', partyName: '', partyId: '', customerSearch: '' });
      await Promise.all([fetchData(), fetchCustomers()]);
    } catch (err) {
      console.error(err);
      alert('Failed to identify number: ' + err.message);
    } finally {
      setIdentifying(false);
    }
  };

  const todayIst = toIstDateYmd();
  const followUpBuckets = useMemo(() => partitionFollowUps(followUps, todayIst), [followUps, todayIst]);
  const hourlyBuckets = useMemo(() => computeHourlyActivity(groups), [groups]);
  const staffPerformanceRows = useMemo(
    () => computeStaffPerformance(groups, followUps, team, todayIst),
    [groups, followUps, team, todayIst]
  );

  const visibleGroups = useMemo(() => {
    if (directionFilter === 'ALL') return groups;
    return groups.filter((g) => {
      if (directionFilter === 'INCOMING') return Number(g.incoming_count) > 0;
      if (directionFilter === 'OUTGOING') return Number(g.outgoing_count) > 0;
      if (directionFilter === 'MISSED') return Number(g.missed_count) > 0;
      return true;
    });
  }, [groups, directionFilter]);

  if (userProfile?.role !== 'Admin') {
    return (
      <div className="glass-panel" style={{ padding: '3rem', textAlign: 'center' }}>
        <Activity size={48} className="text-secondary" style={{ margin: '0 auto 1rem', opacity: 0.5 }} />
        <h2>Admin Access Required</h2>
        <p className="text-secondary">You do not have permission to view the Communication Hub.</p>
      </div>
    );
  }

  const formatDuration = (seconds) => {
    if (!seconds || seconds === 0) return '0s';
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    if (h > 0) return `${h}h ${m}m ${s}s`;
    if (m > 0) return `${m}m ${s}s`;
    return `${s}s`;
  };

  const formatDateTime = (isoStr) => {
    if (!isoStr) return '—';
    const d = new Date(isoStr);
    return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  };

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  const renderDeltaBadge = (current, prevValue) => {
    if (!prevSummary) return null;
    const pct = computePctDelta(current, prevValue);
    if (pct === null) return null;
    const positive = pct >= 0;
    return (
      <div style={{ fontSize: '0.74rem', fontWeight: 700, color: positive ? '#15803D' : '#DC2626', marginTop: '0.2rem' }}>
        {positive ? `↗ +${pct}%` : `↘ ${pct}%`} <span style={{ fontWeight: 500, color: '#64748B' }}>vs previous period</span>
      </div>
    );
  };

  const renderDirectionBadge = (dir, type) => {
    if (type === 'MISSED') {
      return (
        <span style={{ color: '#DC2626', display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 600, fontSize: '0.78rem' }}>
          <PhoneMissed size={13} /> Missed
        </span>
      );
    }
    if (dir === 'INCOMING') {
      return (
        <span style={{ color: '#2563EB', display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 600, fontSize: '0.78rem' }}>
          <PhoneIncoming size={13} /> Incoming
        </span>
      );
    }
    if (dir === 'OUTGOING') {
      return (
        <span style={{ color: '#16A34A', display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 600, fontSize: '0.78rem' }}>
          <PhoneOutgoing size={13} /> Outgoing
        </span>
      );
    }
    return <span style={{ fontSize: '0.78rem', color: '#64748B' }}>{dir || 'Unknown'}</span>;
  };

  const renderConversationTable = () => (
    <div
      style={{
        background: '#FFFFFF',
        border: '1px solid #E2E8F0',
        borderRadius: '14px',
        padding: '1rem 1.15rem',
        boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.9rem' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: '#0F172A' }}>Recent customer conversations</h3>
          <p style={{ margin: 0, fontSize: '0.76rem', color: '#64748B' }}>Grouped by mobile number with call summary</p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <select
            value={directionFilter}
            onChange={(e) => setDirectionFilter(e.target.value)}
            style={{
              padding: '0.4rem 0.65rem',
              borderRadius: '8px',
              border: '1px solid #CBD5E1',
              fontSize: '0.82rem',
              background: '#FFFFFF',
            }}
          >
            <option value="ALL">All Calls</option>
            <option value="INCOMING">Incoming Only</option>
            <option value="OUTGOING">Outgoing Only</option>
            <option value="MISSED">Missed Only</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div style={{ padding: '2.5rem', textAlign: 'center', color: '#64748B' }}>
          <RefreshCw size={22} className="animate-spin" style={{ marginBottom: '0.5rem', color: '#16A34A' }} />
          <div style={{ fontSize: '0.88rem' }}>Loading customer conversations...</div>
        </div>
      ) : visibleGroups.length === 0 ? (
        <div style={{ padding: '2.5rem', textAlign: 'center', color: '#64748B', fontSize: '0.88rem' }}>
          No call records found for the selected filters.
        </div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid #E2E8F0', color: '#64748B', fontSize: '0.75rem' }}>
                <th style={{ padding: '0.5rem 0.45rem', textAlign: 'left' }}>Mobile Number</th>
                <th style={{ padding: '0.5rem 0.45rem', textAlign: 'left' }}>Customer / Contact</th>
                <th style={{ padding: '0.5rem 0.45rem', textAlign: 'right' }}>Total</th>
                <th style={{ padding: '0.5rem 0.45rem', textAlign: 'right' }}>In</th>
                <th style={{ padding: '0.5rem 0.45rem', textAlign: 'right' }}>Out</th>
                <th style={{ padding: '0.5rem 0.45rem', textAlign: 'right' }}>Missed</th>
                <th style={{ padding: '0.5rem 0.45rem', textAlign: 'left' }}>Last Contact</th>
                <th style={{ padding: '0.5rem 0.45rem', textAlign: 'left' }}>Assigned Staff</th>
                <th style={{ padding: '0.5rem 0.45rem', textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {visibleGroups.map((g) => {
                const isExpanded = Boolean(expandedRows[g.normalized_phone]);
                const events = Array.isArray(g.events_json) ? g.events_json : [];
                const latestStaff = events[0]?.staff_name || '—';
                const partyNotes = g.party_id ? (interactionsByParty[g.party_id] || []) : [];
                const latestNote = partyNotes[0] || null;
                const previousNotes = partyNotes.slice(1, 4);
                const phoneMatches = findPhoneMatches(customers, g.normalized_phone);
                const isAmbiguous = phoneMatches.length > 1;
                const telUrl = buildTelLink(g.normalized_phone);
                const waUrl = buildWhatsAppLink(g.normalized_phone);

                return (
                  <React.Fragment key={g.normalized_phone}>
                    <tr
                      onClick={() => toggleRow(g.normalized_phone)}
                      style={{
                        borderBottom: '1px solid #F1F5F9',
                        cursor: 'pointer',
                        background: isExpanded ? '#F8FAFC' : '#FFFFFF',
                      }}
                    >
                      <td style={{ padding: '0.65rem 0.45rem', fontFamily: 'monospace', fontWeight: 600, whiteSpace: 'nowrap' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                          {isExpanded ? <ChevronDown size={14} color="#64748B" /> : <ChevronRight size={14} color="#64748B" />}
                          {g.display_phone}
                        </span>
                      </td>

                      <td style={{ padding: '0.65rem 0.45rem' }}>
                        {g.party_id ? (
                          <div>
                            <Link
                              to={`/customers/${g.party_id}`}
                              onClick={(e) => e.stopPropagation()}
                              style={{ fontWeight: 700, color: '#0F172A', textDecoration: 'none' }}
                            >
                              {g.party_name || 'Customer'}
                            </Link>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginTop: '2px' }}>
                              <span style={{ fontSize: '10px', fontWeight: 700, padding: '1px 6px', borderRadius: '999px', background: '#DCFCE7', color: '#15803D' }}>
                                Known
                              </span>
                              {isAmbiguous && (
                                <span
                                  title={`Multiple customers (${phoneMatches.length}) share this phone number`}
                                  style={{ fontSize: '10px', fontWeight: 700, padding: '1px 6px', borderRadius: '999px', background: '#FEF3C7', color: '#B45309', display: 'inline-flex', alignItems: 'center', gap: '2px' }}
                                >
                                  <AlertTriangle size={10} /> {phoneMatches.length} matches
                                </span>
                              )}
                            </div>
                          </div>
                        ) : (
                          <span style={{ fontSize: '11px', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', background: '#FEF3C7', color: '#B45309' }}>
                            Unknown
                          </span>
                        )}
                      </td>

                      <td style={{ padding: '0.65rem 0.45rem', textAlign: 'right', fontWeight: 700 }}>{g.total_calls}</td>
                      <td style={{ padding: '0.65rem 0.45rem', textAlign: 'right', color: '#2563EB', fontWeight: 600 }}>{g.incoming_count}</td>
                      <td style={{ padding: '0.65rem 0.45rem', textAlign: 'right', color: '#16A34A', fontWeight: 600 }}>{g.outgoing_count}</td>
                      <td style={{ padding: '0.65rem 0.45rem', textAlign: 'right', color: Number(g.missed_count) > 0 ? '#DC2626' : '#64748B', fontWeight: 600 }}>
                        {g.missed_count}
                      </td>
                      <td style={{ padding: '0.65rem 0.45rem', whiteSpace: 'nowrap', fontSize: '0.8rem', color: '#475569' }}>
                        {formatDateTime(g.last_call_at)}
                      </td>
                      <td style={{ padding: '0.65rem 0.45rem', whiteSpace: 'nowrap', fontSize: '0.8rem', color: '#334155' }}>
                        {latestStaff}
                      </td>

                      <td style={{ padding: '0.65rem 0.45rem', textAlign: 'right', whiteSpace: 'nowrap' }} onClick={(e) => e.stopPropagation()}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                          {telUrl && (
                            <a
                              href={telUrl}
                              title="Call"
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px',
                                padding: '4px 8px',
                                borderRadius: '6px',
                                background: '#16A34A',
                                color: '#FFFFFF',
                                fontSize: '0.75rem',
                                fontWeight: 600,
                                textDecoration: 'none',
                              }}
                            >
                              <Phone size={12} /> Call
                            </a>
                          )}
                          {waUrl && (
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Open WhatsApp"
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px',
                                padding: '4px 8px',
                                borderRadius: '6px',
                                background: '#15803D',
                                color: '#FFFFFF',
                                fontSize: '0.75rem',
                                fontWeight: 600,
                                textDecoration: 'none',
                              }}
                            >
                              <MessageCircle size={12} /> WhatsApp
                            </a>
                          )}
                          {g.party_id ? (
                            <button
                              type="button"
                              onClick={() => {
                                setPreselectedCustomerId(g.party_id);
                                setActiveTab('overview');
                              }}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px',
                                padding: '4px 8px',
                                borderRadius: '6px',
                                border: '1px solid #CBD5E1',
                                background: '#FFFFFF',
                                color: '#0F172A',
                                fontSize: '0.75rem',
                                fontWeight: 600,
                                cursor: 'pointer',
                              }}
                            >
                              <FileEdit size={12} /> Add update
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                setIdentifyModal({
                                  open: true,
                                  phone: g.normalized_phone,
                                  displayPhone: g.display_phone,
                                  partyName: '',
                                  partyId: '',
                                  customerSearch: '',
                                })
                              }
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px',
                                padding: '4px 8px',
                                borderRadius: '6px',
                                border: '1px solid #CBD5E1',
                                background: '#FFFFFF',
                                color: '#0F172A',
                                fontSize: '0.75rem',
                                fontWeight: 600,
                                cursor: 'pointer',
                              }}
                            >
                              <UserPlus size={12} /> Identify customer
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>

                    {isExpanded && (
                      <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0' }}>
                        <td colSpan={9} style={{ padding: '0.85rem 1rem' }}>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '0.85rem' }}>
                            {/* Call Timeline */}
                            <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '10px', padding: '0.75rem' }}>
                              <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#0F172A', marginBottom: '0.5rem' }}>
                                Recent call timeline ({events.length} calls)
                              </div>
                              <div style={{ display: 'grid', gap: '0.4rem', maxHeight: '180px', overflowY: 'auto' }}>
                                {events.map((ev, idx) => (
                                  <div
                                    key={ev.id || idx}
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'space-between',
                                      gap: '0.5rem',
                                      fontSize: '0.78rem',
                                      padding: '0.35rem 0.45rem',
                                      background: '#F8FAFC',
                                      borderRadius: '6px',
                                    }}
                                  >
                                    {renderDirectionBadge(ev.direction, ev.call_type)}
                                    <span style={{ color: '#475569' }}>{formatDateTime(ev.started_at)}</span>
                                    <span style={{ fontFamily: 'monospace', color: '#0F172A' }}>{formatDuration(ev.duration_seconds)}</span>
                                    <span style={{ color: '#334155', fontWeight: 600 }}>{ev.staff_name || '—'}</span>
                                  </div>
                                ))}
                              </div>
                            </div>

                            {/* Latest & Previous Interaction Notes */}
                            <div style={{ background: '#DCFCE7', border: '1px solid #BBF7D0', borderRadius: '10px', padding: '0.75rem' }}>
                              <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#15803D', marginBottom: '0.4rem' }}>
                                Latest Note
                              </div>
                              {latestNote ? (
                                <div>
                                  <div style={{ fontSize: '0.82rem', fontWeight: 600, color: '#0F172A' }}>
                                    {latestNote.channel} — {latestNote.outcome}
                                  </div>
                                  {latestNote.note && (
                                    <div style={{ fontSize: '0.8rem', color: '#1E293B', marginTop: '3px' }}>{latestNote.note}</div>
                                  )}
                                  <div style={{ fontSize: '0.72rem', color: '#475569', marginTop: '4px' }}>
                                    Added {formatDateTime(latestNote.created_at)}
                                  </div>
                                  {previousNotes.length > 0 && (
                                    <div style={{ marginTop: '0.6rem', paddingTop: '0.5rem', borderTop: '1px solid #BBF7D0' }}>
                                      <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#15803D', marginBottom: '0.25rem' }}>
                                        Previous Notes:
                                      </div>
                                      {previousNotes.map((pn) => (
                                        <div key={pn.id} style={{ fontSize: '0.74rem', color: '#334155', marginBottom: '2px' }}>
                                          • {pn.outcome}: {pn.note || '—'} ({formatDateTime(pn.created_at)})
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <div style={{ fontSize: '0.8rem', color: '#475569' }}>
                                  No manual interaction notes recorded yet.
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.9rem', paddingTop: '0.75rem', borderTop: '1px solid #F1F5F9', fontSize: '0.82rem', color: '#64748B' }}>
          <span>Page {page} of {totalPages} ({totalCount} contacts)</span>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button type="button" className="btn btn-secondary btn-sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              Previous
            </button>
            <button type="button" className="btn btn-secondary btn-sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="animate-fade-in" style={{ maxWidth: '1440px', margin: '0 auto', paddingBottom: '80px' }}>
      {/* ─── HEADER & GLOBAL FILTERS ───────────────────────────────────── */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '1rem',
          marginBottom: '1rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <div style={{ width: '40px', height: '40px', borderRadius: '10px', background: '#DCFCE7', color: '#16A34A', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <PhoneCall size={22} />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: '1.5rem', fontWeight: 700, color: '#0F172A' }}>Communication Hub</h1>
            <p style={{ margin: 0, fontSize: '0.85rem', color: '#64748B' }}>Customer conversations, staff activity and follow-ups.</p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          <select
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            style={{ padding: '0.48rem 0.75rem', borderRadius: '8px', border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: '0.84rem' }}
          >
            <option value="today">Today</option>
            <option value="yesterday">Yesterday</option>
            <option value="week">This Week</option>
            <option value="month">This Month</option>
            <option value="custom">Custom Range</option>
          </select>

          {dateFilter === 'custom' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
              <input type="date" value={customStart} onChange={(e) => setCustomStart(e.target.value)} style={{ padding: '0.42rem', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.82rem' }} />
              <span style={{ fontSize: '0.8rem', color: '#64748B' }}>to</span>
              <input type="date" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} style={{ padding: '0.42rem', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.82rem' }} />
            </div>
          )}

          <select
            value={staffFilter}
            onChange={(e) => setStaffFilter(e.target.value)}
            style={{ padding: '0.48rem 0.75rem', borderRadius: '8px', border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: '0.84rem' }}
          >
            <option value="all">All Staff</option>
            {team.map((u) => (
              <option key={u.id} value={u.id}>{u.display_name || u.email}</option>
            ))}
          </select>

          <div style={{ position: 'relative' }}>
            <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#64748B' }} />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Customer name or mobile"
              style={{
                padding: '0.46rem 0.75rem 0.46rem 1.9rem',
                borderRadius: '8px',
                border: '1px solid #CBD5E1',
                background: '#FFFFFF',
                fontSize: '0.84rem',
                minWidth: '190px',
              }}
            />
          </div>

          <button
            type="button"
            onClick={handleRefreshAll}
            disabled={loading}
            className="btn btn-secondary"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', padding: '0.46rem 0.85rem', fontSize: '0.84rem' }}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>
      </div>

      {/* ─── NAVIGATION TABS ───────────────────────────────────────────── */}
      <div style={{ display: 'flex', gap: '0.25rem', borderBottom: '1px solid #E2E8F0', marginBottom: '1.15rem', overflowX: 'auto' }}>
        {TABS.map(({ id, label, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.45rem',
                padding: '0.6rem 1rem',
                border: 'none',
                borderBottom: active ? '2px solid #16A34A' : '2px solid transparent',
                background: 'transparent',
                color: active ? '#15803D' : '#475569',
                fontWeight: active ? 700 : 600,
                fontSize: '0.88rem',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              <Icon size={15} />
              {label}
            </button>
          );
        })}
      </div>

      {queryError && (
        <div style={{ marginBottom: '1rem', padding: '0.85rem 1rem', background: '#FEF2F2', color: '#B91C1C', borderRadius: '10px', border: '1px solid #FECACA', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
          <span><strong>Communication data could not be loaded.</strong> {queryError}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleRefreshAll}>Retry</button>
        </div>
      )}

      {/* ─── 6 KPI CARDS ───────────────────────────────────────────────── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '0.85rem', marginBottom: '1.25rem' }}>
        <div style={{ background: '#F0FDF4', border: '1px solid #BBF7D0', borderRadius: '12px', padding: '0.9rem 1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.78rem', fontWeight: 600, color: '#15803D' }}>
            <PhoneCall size={14} /> Total Calls
          </div>
          <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#0F172A', marginTop: '0.2rem' }}>{summary.totalCalls}</div>
          {renderDeltaBadge(summary.totalCalls, prevSummary?.totalCalls)}
        </div>

        <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '0.9rem 1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.78rem', fontWeight: 600, color: '#2563EB' }}>
            <PhoneIncoming size={14} /> Incoming Calls
          </div>
          <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#0F172A', marginTop: '0.2rem' }}>{summary.incoming}</div>
          {renderDeltaBadge(summary.incoming, prevSummary?.incoming)}
        </div>

        <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '0.9rem 1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.78rem', fontWeight: 600, color: '#16A34A' }}>
            <PhoneOutgoing size={14} /> Outgoing Calls
          </div>
          <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#0F172A', marginTop: '0.2rem' }}>{summary.outgoing}</div>
          {renderDeltaBadge(summary.outgoing, prevSummary?.outgoing)}
        </div>

        <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '0.9rem 1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.78rem', fontWeight: 600, color: '#475569' }}>
            <Clock size={14} /> Talk Time
          </div>
          <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#0F172A', marginTop: '0.2rem' }}>{formatDuration(summary.talkSeconds)}</div>
          {renderDeltaBadge(summary.talkSeconds, prevSummary?.talkSeconds)}
        </div>

        <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '0.9rem 1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.78rem', fontWeight: 600, color: '#15803D' }}>
            <Users size={14} /> Known Contacts
          </div>
          <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#15803D', marginTop: '0.2rem' }}>{summary.known}</div>
          {renderDeltaBadge(summary.known, prevSummary?.known)}
        </div>

        <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '0.9rem 1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.78rem', fontWeight: 600, color: '#B45309' }}>
            <UserX size={14} /> Unknown Numbers
          </div>
          <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#0F172A', marginTop: '0.2rem' }}>{summary.unknown}</div>
          {renderDeltaBadge(summary.unknown, prevSummary?.unknown)}
        </div>
      </div>

      {/* ─── TAB CONTENT ───────────────────────────────────────────────── */}
      {activeTab === 'overview' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '1.25rem', alignItems: 'start' }}>
          {/* Left Column (~2fr on wide screens via flex/grid) */}
          <div style={{ gridColumn: 'span 2', display: 'grid', gap: '1.25rem', minWidth: 0 }}>
            {renderConversationTable()}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '1.25rem' }}>
              <HourlyActivityChart
                buckets={hourlyBuckets}
                incomingTotal={summary.incoming}
                outgoingTotal={summary.outgoing}
              />
              <StaffPerformanceCard
                rows={staffPerformanceRows}
                selectedStaffId={staffFilter}
                onSelectStaff={setStaffFilter}
              />
            </div>
          </div>

          {/* Right Column */}
          <div style={{ display: 'grid', gap: '1.25rem', minWidth: 0 }}>
            <FollowUpDesk
              dueToday={followUpBuckets.dueToday}
              overdue={followUpBuckets.overdue}
              onComplete={handleCompleteFollowUp}
              completingId={completingFollowUpId}
            />
            <LogInteractionForm
              customers={customers}
              preselectedCustomerId={preselectedCustomerId}
              onSaveInteraction={handleSaveInteraction}
            />
          </div>
        </div>
      )}

      {activeTab === 'history' && renderConversationTable()}

      {activeTab === 'followups' && (
        <div style={{ display: 'grid', gap: '1.25rem' }}>
          <FollowUpDesk
            dueToday={followUpBuckets.dueToday}
            overdue={followUpBuckets.overdue}
            onComplete={handleCompleteFollowUp}
            completingId={completingFollowUpId}
          />
          <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '14px', padding: '1rem 1.15rem' }}>
            <h3 style={{ margin: '0 0 0.75rem', fontSize: '0.98rem', fontWeight: 700, color: '#0F172A' }}>
              Upcoming ({followUpBuckets.upcoming.length}) &amp; Completed ({followUpBuckets.completed.length})
            </h3>
            <div style={{ display: 'grid', gap: '0.5rem' }}>
              {[...followUpBuckets.upcoming, ...followUpBuckets.completed.slice(0, 20)].map((f) => (
                <div
                  key={f.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.75rem',
                    padding: '0.6rem 0.75rem',
                    borderRadius: '8px',
                    border: '1px solid #E2E8F0',
                    background: f.status === 'Completed' ? '#F8FAFC' : '#FFFFFF',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.86rem' }}>{f.party?.display_name || 'Customer'}</div>
                    <div style={{ fontSize: '0.76rem', color: '#64748B' }}>
                      {f.follow_up_date} • {f.assigned_owner?.display_name || 'Unassigned'} • {f.reason || 'Follow-up'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <span
                      style={{
                        fontSize: '0.74rem',
                        fontWeight: 700,
                        padding: '2px 8px',
                        borderRadius: '999px',
                        background: f.status === 'Completed' ? '#DCFCE7' : '#EFF6FF',
                        color: f.status === 'Completed' ? '#15803D' : '#1D4ED8',
                      }}
                    >
                      {f.status}
                    </span>
                    {f.status !== 'Completed' && (
                      <button
                        type="button"
                        disabled={completingFollowUpId === f.id}
                        onClick={() => handleCompleteFollowUp(f)}
                        className="btn btn-secondary btn-sm"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                      >
                        <CheckCircle2 size={13} /> Complete
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {followUpBuckets.upcoming.length === 0 && followUpBuckets.completed.length === 0 && (
                <div style={{ fontSize: '0.84rem', color: '#64748B' }}>No upcoming or completed follow-ups.</div>
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'staff' && (
        <StaffPerformanceCard
          rows={staffPerformanceRows}
          selectedStaffId={staffFilter}
          onSelectStaff={setStaffFilter}
        />
      )}

      {activeTab === 'sales' && (
        <SalesIntelligenceTab
          customers={customers}
          callEvents={salesIntelData.callEvents}
          interactions={salesIntelData.interactions}
          requirements={salesIntelData.requirements}
          dispatches={salesIntelData.dispatches}
          tallyTxns={salesIntelData.tallyTxns}
          followUps={followUps}
          team={team}
          startDateIso={getDateRange().start.toISOString()}
          endDateIso={getDateRange().end.toISOString()}
          staffFilter={staffFilter}
          searchTerm={searchTerm}
          loading={salesIntelData.loading}
          onSelectCustomerForUpdate={(custId) => {
            setPreselectedCustomerId(custId);
            setActiveTab('overview');
          }}
        />
      )}

      {/* ─── IDENTIFY UNKNOWN NUMBER MODAL ─────────────────────────────── */}
      {identifyModal.open && (
        <div className="modal-backdrop" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div className="glass-panel" style={{ width: '92%', maxWidth: '460px', padding: '1.5rem', background: '#FFFFFF', borderRadius: '14px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>Identify Unknown Number</h3>
              <button
                type="button"
                onClick={() => setIdentifyModal({ open: false, phone: '', displayPhone: '', partyName: '', partyId: '', customerSearch: '' })}
                style={{ background: 'none', border: 'none', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>
            <p style={{ fontSize: '0.85rem', color: '#475569', marginBottom: '1rem' }}>
              Link <strong>{identifyModal.displayPhone}</strong> to an existing CRM customer or create a new customer record.
            </p>
            <form onSubmit={handleIdentifySubmit} style={{ display: 'grid', gap: '0.85rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.25rem' }}>Search Existing Customer</label>
                <input
                  type="text"
                  placeholder="Filter by name or mobile..."
                  value={identifyModal.customerSearch}
                  onChange={(e) => setIdentifyModal({ ...identifyModal, customerSearch: e.target.value })}
                  style={{ width: '100%', padding: '0.45rem 0.65rem', borderRadius: '8px', border: '1px solid #CBD5E1', marginBottom: '0.35rem', fontSize: '0.84rem' }}
                />
                <select
                  value={identifyModal.partyId}
                  onChange={(e) => setIdentifyModal({ ...identifyModal, partyId: e.target.value, partyName: '' })}
                  style={{ width: '100%', padding: '0.48rem', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.84rem' }}
                >
                  <option value="">-- Create New Customer Below --</option>
                  {customers
                    .filter((c) => {
                      const q = identifyModal.customerSearch.trim().toLowerCase();
                      if (!q) return true;
                      return String(c.display_name || '').toLowerCase().includes(q) || String(c.mobile || '').includes(q);
                    })
                    .slice(0, 100)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.display_name} {c.mobile ? `(${c.mobile})` : ''}
                      </option>
                    ))}
                </select>
              </div>

              {!identifyModal.partyId && (
                <div>
                  <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.25rem' }}>New Customer Name</label>
                  <input
                    type="text"
                    required={!identifyModal.partyId}
                    placeholder="e.g. Ramesh Dairy Farm"
                    value={identifyModal.partyName}
                    onChange={(e) => setIdentifyModal({ ...identifyModal, partyName: e.target.value })}
                    style={{ width: '100%', padding: '0.48rem 0.65rem', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.84rem' }}
                  />
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '0.5rem' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setIdentifyModal({ open: false, phone: '', displayPhone: '', partyName: '', partyId: '', customerSearch: '' })}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={identifying}>
                  {identifying ? 'Saving...' : 'Save & Link'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
