import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Truck, Users, Search, Calendar, X, ExternalLink, AlertCircle, RefreshCw } from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  fetchCustomerTransporterHistory,
  filterTransporterHistory,
  computeTransporterHistorySummary,
  paginateTransporterHistory,
} from '../lib/customerTransporterHistory';

const PAGE_SIZE = 10;

function formatDisplayDate(ymd) {
  if (!ymd) return 'Not Available';
  const [y, m, d] = String(ymd).split('-');
  if (!y || !m || !d) return ymd;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const mLabel = months[Number(m) - 1] || m;
  return `${d} ${mLabel} ${y}`;
}

export default function CustomerTransporterHistoryTab({ customerId, requirements }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchCustomerTransporterHistory(supabase, customerId, requirements);
      setRows(data);
    } catch (err) {
      setError(err?.message || 'Failed to load transporter pickup history.');
    } finally {
      setLoading(false);
    }
  }, [customerId, requirements]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    setPage(1);
  }, [search, fromDate, toDate]);

  const summary = useMemo(() => computeTransporterHistorySummary(rows), [rows]);

  const filteredRows = useMemo(
    () => filterTransporterHistory(rows, { search, fromDate, toDate }),
    [rows, search, fromDate, toDate]
  );

  const paginated = useMemo(
    () => paginateTransporterHistory(filteredRows, page, PAGE_SIZE),
    [filteredRows, page]
  );

  const hasFilters = Boolean(search.trim() || fromDate || toDate);

  const clearFilters = () => {
    setSearch('');
    setFromDate('');
    setToDate('');
    setPage(1);
  };

  return (
    <div className="animate-fade-in" style={{ display: 'grid', gap: '1.25rem' }}>
      {/* Summary Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
        <div className="cv-panel" style={{ padding: '1.25rem', display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <div style={{ width: '44px', height: '44px', borderRadius: '10px', background: '#DCFCE7', color: '#16A34A', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Truck size={22} />
          </div>
          <div>
            <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', fontWeight: 600 }}>Total Dispatches</div>
            <div style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.2 }}>
              {loading ? '—' : summary.totalDispatches}
            </div>
          </div>
        </div>

        <div className="cv-panel" style={{ padding: '1.25rem', display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <div style={{ width: '44px', height: '44px', borderRadius: '10px', background: '#DBEAFE', color: '#2563EB', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Users size={22} />
          </div>
          <div>
            <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', fontWeight: 600 }}>Unique Transporters</div>
            <div style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.2 }}>
              {loading ? '—' : summary.uniqueTransporters}
            </div>
          </div>
        </div>
      </div>

      {/* Filters & Table Panel */}
      <div className="cv-panel" style={{ padding: '1.25rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              Transporter Pickup History
            </h3>
            <p style={{ margin: '0.2rem 0 0', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              Historical dispatch records sorted newest first by recorded dispatch date (dispatch_date).
            </p>
          </div>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={loadHistory}
            disabled={loading}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', padding: '0.4rem 0.75rem', fontSize: '0.85rem' }}
          >
            <RefreshCw size={14} />
            Refresh
          </button>
        </div>

        {/* Search & Date Filters */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center', marginBottom: '1rem' }}>
          <div style={{ position: 'relative', flex: '1 1 240px', minWidth: '200px' }}>
            <Search size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search transporter name or mobile..."
              style={{
                width: '100%',
                padding: '0.5rem 0.75rem 0.5rem 2rem',
                borderRadius: '8px',
                border: '1px solid var(--border-color, #CBD5E1)',
                fontSize: '0.88rem',
                background: 'var(--bg-surface, #FFF)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
            <Calendar size={15} style={{ color: 'var(--text-muted)' }} />
            <input
              type="date"
              aria-label="From Date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              style={{
                padding: '0.45rem 0.6rem',
                borderRadius: '8px',
                border: '1px solid var(--border-color, #CBD5E1)',
                fontSize: '0.85rem',
                background: 'var(--bg-surface, #FFF)',
                color: 'var(--text-primary)',
              }}
            />
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>to</span>
            <input
              type="date"
              aria-label="To Date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              style={{
                padding: '0.45rem 0.6rem',
                borderRadius: '8px',
                border: '1px solid var(--border-color, #CBD5E1)',
                fontSize: '0.85rem',
                background: 'var(--bg-surface, #FFF)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          {hasFilters && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={clearFilters}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', padding: '0.45rem 0.75rem', fontSize: '0.85rem' }}
            >
              <X size={14} /> Clear Filters
            </button>
          )}
        </div>

        {error && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.85rem 1rem', borderRadius: '8px', background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C', marginBottom: '1rem', fontSize: '0.9rem' }}>
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        {loading ? (
          <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
            Loading transporter pickup history...
          </div>
        ) : paginated.totalItems === 0 ? (
          <div style={{ padding: '2.5rem 1rem', textAlign: 'center', color: 'var(--text-muted)' }}>
            <Truck size={32} style={{ opacity: 0.35, marginBottom: '0.5rem' }} />
            <div style={{ fontSize: '0.95rem', fontWeight: 600, color: 'var(--text-primary)' }}>
              {hasFilters ? 'No dispatches match your filters' : 'No dispatch history recorded for this customer'}
            </div>
            <div style={{ fontSize: '0.82rem', marginTop: '0.25rem' }}>
              {hasFilters ? 'Try clearing or adjusting the search or date range.' : 'Transporter pickups will appear here once dispatches are created.'}
            </div>
          </div>
        ) : (
          <>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.9rem' }}>
                <thead>
                  <tr style={{ borderBottom: '2px solid var(--border-color, #E2E8F0)', color: 'var(--text-muted)', fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                    <th style={{ padding: '0.65rem 0.75rem' }}>Pickup Date</th>
                    <th style={{ padding: '0.65rem 0.75rem' }}>Transporter Name</th>
                    <th style={{ padding: '0.65rem 0.75rem' }}>Mobile Number</th>
                    <th style={{ padding: '0.65rem 0.75rem' }}>Dispatch Reference</th>
                    <th style={{ padding: '0.65rem 0.75rem' }}>Quantity</th>
                    <th style={{ padding: '0.65rem 0.75rem', textAlign: 'right' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {paginated.items.map((row) => (
                    <tr key={row.id} style={{ borderBottom: '1px solid var(--border-color, #F1F5F9)' }}>
                      <td style={{ padding: '0.75rem', whiteSpace: 'nowrap', fontWeight: 600, color: 'var(--text-primary)' }}>
                        {formatDisplayDate(row.pickupDate)}
                      </td>
                      <td style={{ padding: '0.75rem', color: row.hasTransporterName ? 'var(--text-primary)' : 'var(--text-muted)', fontStyle: row.hasTransporterName ? 'normal' : 'italic' }}>
                        {row.transporterName}
                      </td>
                      <td style={{ padding: '0.75rem', whiteSpace: 'nowrap', fontFamily: row.hasDriverMobile ? 'monospace' : 'inherit', color: row.hasDriverMobile ? 'var(--text-primary)' : 'var(--text-muted)', fontStyle: row.hasDriverMobile ? 'normal' : 'italic' }}>
                        {row.driverMobile}
                      </td>
                      <td style={{ padding: '0.75rem', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                        <div>{row.dispatchReference}</div>
                        {row.truckNumber && (
                          <div style={{ fontSize: '0.75rem', opacity: 0.85 }}>Truck: {row.truckNumber}</div>
                        )}
                      </td>
                      <td style={{ padding: '0.75rem', whiteSpace: 'nowrap', fontWeight: 600 }}>
                        {row.quantity !== null ? `${row.quantity} ${row.unit}` : '—'}
                      </td>
                      <td style={{ padding: '0.75rem', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <Link
                          to={`/dispatches/${row.id}`}
                          className="btn btn-secondary"
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', padding: '0.3rem 0.65rem', fontSize: '0.8rem', textDecoration: 'none' }}
                        >
                          View Dispatch <ExternalLink size={12} />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {paginated.totalPages > 1 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '1rem', paddingTop: '0.75rem', borderTop: '1px solid var(--border-color, #F1F5F9)', flexWrap: 'wrap', gap: '0.5rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                <span>
                  Showing {(paginated.page - 1) * PAGE_SIZE + 1}–{Math.min(paginated.page * PAGE_SIZE, paginated.totalItems)} of {paginated.totalItems} dispatches
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={paginated.page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    style={{ padding: '0.3rem 0.7rem', fontSize: '0.82rem' }}
                  >
                    Previous
                  </button>
                  <span>
                    Page {paginated.page} of {paginated.totalPages}
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={paginated.page >= paginated.totalPages}
                    onClick={() => setPage((p) => Math.min(paginated.totalPages, p + 1))}
                    style={{ padding: '0.3rem 0.7rem', fontSize: '0.82rem' }}
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
