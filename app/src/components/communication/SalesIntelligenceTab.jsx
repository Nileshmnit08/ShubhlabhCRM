import React, { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import Papa from 'papaparse';
import {
  TrendingUp,
  Download,
  Phone,
  MessageCircle,
  FileEdit,
  ExternalLink,
  Users,
  ArrowRight,
  Info,
} from 'lucide-react';
import { buildTelLink, buildWhatsAppLink } from '../../lib/communicationHub';
import {
  ENGAGEMENT_SEGMENTS,
  buildCustomerSalesIntelligence,
  computeSalesFunnel,
  computeStaffSalesIntelligence,
  filterCustomerSalesIntelligence,
  buildSalesIntelligenceCsvRows,
} from '../../lib/salesConversionIntelligence';

function formatShortDate(val) {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val).slice(0, 10);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export default function SalesIntelligenceTab({
  customers = [],
  callEvents = [],
  interactions = [],
  requirements = [],
  dispatches = [],
  tallyTxns = [],
  followUps = [],
  team = [],
  startDateIso,
  endDateIso,
  staffFilter = 'all',
  searchTerm = '',
  loading = false,
  onSelectCustomerForUpdate,
}) {
  const [segment, setSegment] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [reqStatusFilter, setReqStatusFilter] = useState('all');
  const [dispatchFilter, setDispatchFilter] = useState('all');
  const [inactivityDays, setInactivityDays] = useState(15);
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const customerRows = useMemo(
    () =>
      buildCustomerSalesIntelligence({
        customers,
        callEvents,
        interactions,
        requirements,
        dispatches,
        tallyTxns,
        team,
        startDateIso,
        endDateIso,
        inactivityDays,
      }),
    [customers, callEvents, interactions, requirements, dispatches, tallyTxns, team, startDateIso, endDateIso, inactivityDays]
  );

  const funnelStages = useMemo(() => computeSalesFunnel(customerRows), [customerRows]);

  const staffRows = useMemo(
    () =>
      computeStaffSalesIntelligence({
        team,
        callEvents,
        requirements,
        dispatches,
        followUps,
      }),
    [team, callEvents, requirements, dispatches, followUps]
  );

  const categories = useMemo(
    () => [...new Set(customerRows.map((r) => r.category).filter(Boolean))].sort(),
    [customerRows]
  );

  const segmentCounts = useMemo(() => {
    const counts = { all: customerRows.length };
    for (const seg of ENGAGEMENT_SEGMENTS) {
      if (seg.id !== 'all') {
        counts[seg.id] = customerRows.filter((r) => r.segments.includes(seg.id)).length;
      }
    }
    return counts;
  }, [customerRows]);

  const filteredRows = useMemo(
    () =>
      filterCustomerSalesIntelligence(customerRows, {
        search: searchTerm,
        staffId: staffFilter,
        category: categoryFilter,
        segment,
        reqStatus: reqStatusFilter,
        dispatchStatus: dispatchFilter,
      }),
    [customerRows, searchTerm, staffFilter, categoryFilter, segment, reqStatusFilter, dispatchFilter]
  );

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const pagedRows = useMemo(() => {
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * pageSize;
    return filteredRows.slice(start, start + pageSize);
  }, [filteredRows, page, totalPages]);

  const handleExportCsv = () => {
    const csvRows = buildSalesIntelligenceCsvRows(filteredRows);
    const csv = Papa.unparse(csvRows);
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Customer_Sales_Intelligence_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <div style={{ padding: '3rem', textAlign: 'center', background: '#FFFFFF', borderRadius: '14px', border: '1px solid #E2E8F0', color: '#64748B' }}>
        Loading Customer Sales Intelligence...
      </div>
    );
  }

  return (
    <div style={{ display: 'grid', gap: '1.25rem' }}>
      {/* 1. Communication-to-Sales Funnel */}
      <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '14px', padding: '1rem 1.25rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.9rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <TrendingUp size={18} color="#16A34A" />
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: '#0F172A' }}>
              Communication-to-Sales Funnel
            </h3>
          </div>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.75rem', color: '#64748B' }}>
            <Info size={13} /> Distinct customer progression / association (not proven call attribution)
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '0.85rem' }}>
          {funnelStages.map((st, idx) => (
            <div
              key={st.id}
              style={{
                padding: '0.9rem 1rem',
                borderRadius: '12px',
                background: idx === 0 ? '#F0FDF4' : '#F8FAFC',
                border: '1px solid #E2E8F0',
                position: 'relative',
              }}
            >
              <div style={{ fontSize: '0.76rem', fontWeight: 600, color: '#475569' }}>{st.label}</div>
              <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#0F172A', marginTop: '0.2rem' }}>{st.count}</div>
              {st.conversionFromPrevPct !== null && (
                <div style={{ fontSize: '0.75rem', color: '#15803D', fontWeight: 700, marginTop: '0.2rem', display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <ArrowRight size={12} /> {st.conversionFromPrevPct}% from previous stage
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* 2. Engagement Segments & Filters */}
      <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '14px', padding: '1rem 1.25rem' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', marginBottom: '0.9rem' }}>
          {ENGAGEMENT_SEGMENTS.map((seg) => {
            const active = segment === seg.id;
            return (
              <button
                key={seg.id}
                type="button"
                onClick={() => {
                  setSegment(seg.id);
                  setPage(1);
                }}
                style={{
                  padding: '0.38rem 0.75rem',
                  borderRadius: '999px',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  border: active ? '1px solid #16A34A' : '1px solid #CBD5E1',
                  background: active ? '#16A34A' : '#FFFFFF',
                  color: active ? '#FFFFFF' : '#334155',
                }}
              >
                {seg.label} ({segmentCounts[seg.id] || 0})
              </button>
            );
          })}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.65rem', marginBottom: '0.9rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
            <select
              value={categoryFilter}
              onChange={(e) => { setCategoryFilter(e.target.value); setPage(1); }}
              style={{ padding: '0.4rem 0.6rem', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.82rem' }}
            >
              <option value="all">All Categories</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>

            <select
              value={reqStatusFilter}
              onChange={(e) => { setReqStatusFilter(e.target.value); setPage(1); }}
              style={{ padding: '0.4rem 0.6rem', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.82rem' }}
            >
              <option value="all">All Req/Order Status</option>
              <option value="New">New</option>
              <option value="Quoted">Quoted</option>
              <option value="Confirmed">Confirmed</option>
              <option value="Dispatched">Dispatched</option>
              <option value="Closed">Closed</option>
            </select>

            <select
              value={dispatchFilter}
              onChange={(e) => { setDispatchFilter(e.target.value); setPage(1); }}
              style={{ padding: '0.4rem 0.6rem', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.82rem' }}
            >
              <option value="all">All Dispatch Status</option>
              <option value="Not Dispatched">Not Dispatched</option>
              <option value="Partially Dispatched">Partially Dispatched</option>
              <option value="Dispatched">Dispatched</option>
            </select>

            <select
              value={inactivityDays}
              onChange={(e) => setInactivityDays(Number(e.target.value))}
              style={{ padding: '0.4rem 0.6rem', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '0.82rem' }}
              title="Inactivity threshold for Needs Attention segment"
            >
              <option value={15}>Attention: 15+ days</option>
              <option value={30}>Attention: 30+ days</option>
            </select>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredRows.length === 0}
            className="btn btn-secondary"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', padding: '0.42rem 0.85rem', fontSize: '0.82rem' }}
          >
            <Download size={14} /> Export CSV ({filteredRows.length})
          </button>
        </div>

        {/* Customer Sales Intelligence Table */}
        {pagedRows.length === 0 ? (
          <div style={{ padding: '2rem', textAlign: 'center', color: '#64748B', fontSize: '0.88rem' }}>
            No customers match the selected intelligence filters.
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid #E2E8F0', color: '#64748B', fontSize: '0.74rem' }}>
                  <th style={{ padding: '0.5rem 0.45rem', textAlign: 'left' }}>Customer</th>
                  <th style={{ padding: '0.5rem 0.45rem', textAlign: 'left' }}>Last Comm.</th>
                  <th style={{ padding: '0.5rem 0.45rem', textAlign: 'right' }}>Calls (In/Out)</th>
                  <th style={{ padding: '0.5rem 0.45rem', textAlign: 'left' }}>Last Contacted By</th>
                  <th style={{ padding: '0.5rem 0.45rem', textAlign: 'right' }}>Reqs</th>
                  <th style={{ padding: '0.5rem 0.45rem', textAlign: 'right' }}>Orders</th>
                  <th style={{ padding: '0.5rem 0.45rem', textAlign: 'right' }}>Dispatched (Qty)</th>
                  <th style={{ padding: '0.5rem 0.45rem', textAlign: 'left' }}>Last Order / Dispatch</th>
                  <th style={{ padding: '0.5rem 0.45rem', textAlign: 'right' }}>Last Purchase</th>
                  <th style={{ padding: '0.5rem 0.45rem', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {pagedRows.map((r) => {
                  const telUrl = buildTelLink(r.mobile);
                  const waUrl = buildWhatsAppLink(r.mobile);
                  return (
                    <tr key={r.customerId} style={{ borderBottom: '1px solid #F1F5F9' }}>
                      <td style={{ padding: '0.6rem 0.45rem' }}>
                        <Link to={`/customers/${r.customerId}`} style={{ fontWeight: 700, color: '#0F172A', textDecoration: 'none' }}>
                          {r.customerName}
                        </Link>
                        <div style={{ fontSize: '0.73rem', color: '#64748B' }}>{r.mobile || 'No mobile'} • {r.category}</div>
                      </td>
                      <td style={{ padding: '0.6rem 0.45rem', whiteSpace: 'nowrap' }}>{formatShortDate(r.lastCommunicationDate)}</td>
                      <td style={{ padding: '0.6rem 0.45rem', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <strong>{r.totalCalls}</strong> <span style={{ color: '#64748B' }}>({r.incomingCalls}/{r.outgoingCalls})</span>
                      </td>
                      <td style={{ padding: '0.6rem 0.45rem' }}>{r.lastContactedBy || '—'}</td>
                      <td style={{ padding: '0.6rem 0.45rem', textAlign: 'right', fontWeight: 600 }}>{r.totalRequirements}</td>
                      <td style={{ padding: '0.6rem 0.45rem', textAlign: 'right', fontWeight: 700, color: '#2563EB' }}>{r.confirmedOrders}</td>
                      <td style={{ padding: '0.6rem 0.45rem', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <strong>{r.dispatchedOrders}</strong> ({r.totalDispatchedQty})
                      </td>
                      <td style={{ padding: '0.6rem 0.45rem', fontSize: '0.76rem', color: '#475569' }}>
                        <div>Ord: {formatShortDate(r.lastOrderDate)}</div>
                        <div>Dsp: {formatShortDate(r.lastDispatchDate)}</div>
                      </td>
                      <td style={{ padding: '0.6rem 0.45rem', textAlign: 'right', fontFamily: 'monospace', fontWeight: 600 }}>
                        {r.lastPurchaseValue !== null ? `₹${r.lastPurchaseValue.toLocaleString('en-IN')}` : '—'}
                      </td>
                      <td style={{ padding: '0.6rem 0.45rem', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', gap: '0.3rem', alignItems: 'center' }}>
                          {telUrl && (
                            <a href={telUrl} title="Call" style={{ padding: '4px 6px', borderRadius: '6px', background: '#DCFCE7', color: '#15803D', display: 'inline-flex' }}>
                              <Phone size={12} />
                            </a>
                          )}
                          {waUrl && (
                            <a href={waUrl} target="_blank" rel="noopener noreferrer" title="WhatsApp" style={{ padding: '4px 6px', borderRadius: '6px', background: '#16A34A', color: '#FFF', display: 'inline-flex' }}>
                              <MessageCircle size={12} />
                            </a>
                          )}
                          {onSelectCustomerForUpdate && (
                            <button
                              type="button"
                              title="Log Interaction / Follow-up"
                              onClick={() => onSelectCustomerForUpdate(r.customerId)}
                              style={{ padding: '4px 6px', borderRadius: '6px', border: '1px solid #CBD5E1', background: '#FFF', cursor: 'pointer', display: 'inline-flex' }}
                            >
                              <FileEdit size={12} />
                            </button>
                          )}
                          <Link
                            to={`/customers/${r.customerId}`}
                            title="Open Profile"
                            style={{ padding: '4px 6px', borderRadius: '6px', border: '1px solid #CBD5E1', background: '#FFF', color: '#0F172A', display: 'inline-flex' }}
                          >
                            <ExternalLink size={12} />
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.85rem', fontSize: '0.8rem', color: '#64748B' }}>
            <span>Page {page} of {totalPages} ({filteredRows.length} customers)</span>
            <div style={{ display: 'flex', gap: '0.45rem' }}>
              <button type="button" className="btn btn-secondary btn-sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next</button>
            </div>
          </div>
        )}
      </div>

      {/* 3. Staff Sales Intelligence */}
      <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '14px', padding: '1rem 1.25rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.85rem' }}>
          <Users size={18} color="#16A34A" />
          <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: '#0F172A' }}>
            Staff Sales Intelligence <span style={{ fontSize: '0.78rem', fontWeight: 500, color: '#64748B' }}>(Verified order ownership via assigned_to)</span>
          </h3>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.83rem' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid #E2E8F0', color: '#64748B', fontSize: '0.75rem' }}>
                <th style={{ padding: '0.45rem 0.5rem', textAlign: 'left' }}>Staff</th>
                <th style={{ padding: '0.45rem 0.5rem', textAlign: 'right' }}>Total Calls</th>
                <th style={{ padding: '0.45rem 0.5rem', textAlign: 'right' }}>Connected</th>
                <th style={{ padding: '0.45rem 0.5rem', textAlign: 'right' }}>Contacted Customers</th>
                <th style={{ padding: '0.45rem 0.5rem', textAlign: 'right' }}>With Reqs</th>
                <th style={{ padding: '0.45rem 0.5rem', textAlign: 'right' }}>Confirmed Orders</th>
                <th style={{ padding: '0.45rem 0.5rem', textAlign: 'right' }}>Dispatched Orders</th>
                <th style={{ padding: '0.45rem 0.5rem', textAlign: 'right' }}>Dispatched Qty</th>
                <th style={{ padding: '0.45rem 0.5rem', textAlign: 'right' }}>Pending Follow-ups</th>
              </tr>
            </thead>
            <tbody>
              {staffRows.map((s) => (
                <tr key={s.staffId || s.staffName} style={{ borderBottom: '1px solid #F1F5F9' }}>
                  <td style={{ padding: '0.55rem 0.5rem', fontWeight: 700, color: '#0F172A' }}>{s.staffName}</td>
                  <td style={{ padding: '0.55rem 0.5rem', textAlign: 'right' }}>{s.totalCalls}</td>
                  <td style={{ padding: '0.55rem 0.5rem', textAlign: 'right' }}>{s.connectedCalls}</td>
                  <td style={{ padding: '0.55rem 0.5rem', textAlign: 'right' }}>{s.uniqueCustomersContacted}</td>
                  <td style={{ padding: '0.55rem 0.5rem', textAlign: 'right' }}>{s.customersWithRequirements}</td>
                  <td style={{ padding: '0.55rem 0.5rem', textAlign: 'right', fontWeight: 700, color: '#2563EB' }}>{s.customersWithConfirmedOrders}</td>
                  <td style={{ padding: '0.55rem 0.5rem', textAlign: 'right', fontWeight: 700, color: '#15803D' }}>{s.customersWithDispatchedOrders}</td>
                  <td style={{ padding: '0.55rem 0.5rem', textAlign: 'right', fontFamily: 'monospace' }}>{s.dispatchedQuantity}</td>
                  <td style={{ padding: '0.55rem 0.5rem', textAlign: 'right', fontWeight: 700, color: s.pendingFollowUps > 0 ? '#DC2626' : '#15803D' }}>
                    {s.pendingFollowUps}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
