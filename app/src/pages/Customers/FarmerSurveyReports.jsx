import React, { useEffect, useState, useCallback, useContext } from 'react';
import { Link } from 'react-router-dom';
import {
  FileText,
  Download,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Eye,
  X,
  RotateCcw,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { AuthContext } from '../../AuthContext';
import { SURVEY_STATUS } from '../../lib/farmerProfile';
import {
  fetchFarmerSurveyReport,
  buildFarmerSurveyCsv,
} from '../../lib/farmerSurveyReport';

const INITIAL_FILTERS = {
  fromDate: '',
  toDate: '',
  salespersonId: 'ALL',
  village: '',
  tehsil: '',
  district: '',
  surveyStatus: 'ALL',
  interestLevel: 'ALL',
};

export default function FarmerSurveyReports() {
  const { userProfile } = useContext(AuthContext);
  const isAdmin = userProfile?.role === 'Admin';
  const [staffList, setStaffList] = useState([]);
  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const [loading, setLoading] = useState(true);
  const [notProvisioned, setNotProvisioned] = useState(false);
  const [error, setError] = useState('');
  const [rows, setRows] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [summary, setSummary] = useState({
    totalFarmersSurveyed: 0,
    completedSurveys: 0,
    incompleteSurveys: 0,
    newFarmersThisMonth: 0,
    totalCows: 0,
    totalBuffaloes: 0,
    totalDailyMilkLitres: 0,
  });
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const [selectedSurvey, setSelectedSurvey] = useState(null);

  useEffect(() => {
    let active = true;
    supabase
      .from('app_users')
      .select('id, display_name, email')
      .eq('is_active', true)
      .order('display_name')
      .then(({ data }) => {
        if (active && data) setStaffList(data);
      });
    return () => {
      active = false;
    };
  }, []);

  const loadReport = useCallback(
    async (targetPage = 1, activeFilters = filters) => {
      setLoading(true);
      setError('');
      const res = await fetchFarmerSurveyReport(supabase, activeFilters, {
        page: targetPage,
        pageSize,
        userId: userProfile?.id || null,
        isAdmin,
      });
      setNotProvisioned(Boolean(res.notProvisioned));
      setRows(res.rows || []);
      setTotalCount(res.totalCount || 0);
      setSummary(res.summary);
      setPage(res.page || 1);
      if (res.error) setError(res.error);
      setLoading(false);
    },
    [filters, userProfile?.id, isAdmin]
  );

  useEffect(() => {
    loadReport(1, filters);
  }, [loadReport, filters]);

  const handleReset = () => {
    setFilters(INITIAL_FILTERS);
  };

  const handleExportCsv = () => {
    if (rows.length === 0) return;
    const csv = buildFarmerSurveyCsv(rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `farmer-survey-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  return (
    <div className="animate-fade-in" style={{ paddingBottom: '3rem' }}>
      <div className="page-header" style={{ flexWrap: 'wrap', gap: '1rem', padding: '1rem 0', borderBottom: '1px solid var(--border)' }}>
        <div>
          <h1 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <FileText size={26} /> Farmer Survey Reports
          </h1>
          <p className="text-secondary" style={{ marginTop: '0.25rem' }}>
            Field Assist first-visit farmer surveys, herd totals, and milk production (farmer-reported vs measured fat).
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button className="btn btn-secondary" onClick={() => loadReport(page, filters)}>
            <RefreshCw size={14} /> Refresh
          </button>
          <button className="btn btn-primary" onClick={handleExportCsv} disabled={rows.length === 0}>
            <Download size={14} /> Export CSV
          </button>
        </div>
      </div>

      {notProvisioned && (
        <div className="glass-panel" style={{ padding: '1rem', marginTop: '1rem', background: '#fffbeb', border: '1px solid #f59e0b' }}>
          <strong>Database Dependency:</strong> Farmer survey table <code>crm_farmer_profiles</code> (Proposal{' '}
          <code>268_sprint_FA_FARMER_FIRST_VISIT_SURVEY_01.sql</code>) has not been applied to production yet.
          No fabricated totals are shown.
        </div>
      )}

      {/* Summary Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '0.75rem', marginTop: '1rem' }}>
        {[
          ['Total Farmers Surveyed', summary.totalFarmersSurveyed],
          ['Completed Surveys', summary.completedSurveys],
          ['Incomplete Surveys', summary.incompleteSurveys],
          ['New Farmers This Month', summary.newFarmersThisMonth],
          ['Total Cows', summary.totalCows],
          ['Total Buffaloes', summary.totalBuffaloes],
          ['Daily Milk (L · Farmer-Reported)', summary.totalDailyMilkLitres],
        ].map(([label, val]) => (
          <div key={label} className="glass-panel" style={{ padding: '0.9rem' }}>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{label}</div>
            <div style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: '0.25rem' }}>{val}</div>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="glass-panel" style={{ padding: '1rem', marginTop: '1rem', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.65rem' }}>
        <input type="date" value={filters.fromDate} onChange={(e) => setFilters((p) => ({ ...p, fromDate: e.target.value }))} style={{ padding: '0.45rem', borderRadius: 6, border: '1px solid var(--border)' }} />
        <input type="date" value={filters.toDate} onChange={(e) => setFilters((p) => ({ ...p, toDate: e.target.value }))} style={{ padding: '0.45rem', borderRadius: 6, border: '1px solid var(--border)' }} />
        {isAdmin && (
          <select value={filters.salespersonId} onChange={(e) => setFilters((p) => ({ ...p, salespersonId: e.target.value }))} style={{ padding: '0.45rem', borderRadius: 6, border: '1px solid var(--border)' }}>
            <option value="ALL">All Salespersons</option>
            {staffList.map((u) => (
              <option key={u.id} value={u.id}>{u.display_name || u.email}</option>
            ))}
          </select>
        )}
        <input type="text" placeholder="Village" value={filters.village} onChange={(e) => setFilters((p) => ({ ...p, village: e.target.value }))} style={{ padding: '0.45rem', borderRadius: 6, border: '1px solid var(--border)' }} />
        <input type="text" placeholder="Tehsil" value={filters.tehsil} onChange={(e) => setFilters((p) => ({ ...p, tehsil: e.target.value }))} style={{ padding: '0.45rem', borderRadius: 6, border: '1px solid var(--border)' }} />
        <input type="text" placeholder="District" value={filters.district} onChange={(e) => setFilters((p) => ({ ...p, district: e.target.value }))} style={{ padding: '0.45rem', borderRadius: 6, border: '1px solid var(--border)' }} />
        <select value={filters.surveyStatus} onChange={(e) => setFilters((p) => ({ ...p, surveyStatus: e.target.value }))} style={{ padding: '0.45rem', borderRadius: 6, border: '1px solid var(--border)' }}>
          <option value="ALL">All Survey Status</option>
          <option value={SURVEY_STATUS.NOT_STARTED}>Not Started</option>
          <option value={SURVEY_STATUS.IN_PROGRESS}>In Progress</option>
          <option value={SURVEY_STATUS.COMPLETED}>Completed</option>
        </select>
        <select value={filters.interestLevel} onChange={(e) => setFilters((p) => ({ ...p, interestLevel: e.target.value }))} style={{ padding: '0.45rem', borderRadius: 6, border: '1px solid var(--border)' }}>
          <option value="ALL">All Interest Levels</option>
          <option value="Hot">Hot</option>
          <option value="Warm">Warm</option>
          <option value="Cold">Cold</option>
        </select>
        <button className="btn btn-secondary" onClick={handleReset} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.35rem' }}>
          <RotateCcw size={14} /> Reset Filters
        </button>
      </div>

      {error && <div className="glass-panel" style={{ padding: '1rem', marginTop: '1rem', color: '#b91c1c' }}>{error}</div>}

      {/* Report Table */}
      <div className="glass-panel" style={{ padding: '1rem', marginTop: '1rem', overflowX: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
          <span className="text-secondary">Matching records: <strong>{totalCount}</strong></span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <button className="btn btn-secondary" disabled={page <= 1 || loading} onClick={() => loadReport(page - 1, filters)}><ChevronLeft size={15} /></button>
            <span>Page {page} of {totalPages}</span>
            <button className="btn btn-secondary" disabled={page >= totalPages || loading} onClick={() => loadReport(page + 1, filters)}><ChevronRight size={15} /></button>
          </div>
        </div>

        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
          <thead>
            <tr style={{ borderBottom: '1px solid var(--border)', textAlign: 'left' }}>
              <th style={{ padding: '0.45rem' }}>Farmer Name</th>
              <th style={{ padding: '0.45rem' }}>Mobile</th>
              <th style={{ padding: '0.45rem' }}>Village</th>
              <th style={{ padding: '0.45rem' }}>Salesperson</th>
              <th style={{ padding: '0.45rem' }}>Cows</th>
              <th style={{ padding: '0.45rem' }}>Buffaloes</th>
              <th style={{ padding: '0.45rem' }}>Milk (L)</th>
              <th style={{ padding: '0.45rem' }}>Feed Brand</th>
              <th style={{ padding: '0.45rem' }}>Problems</th>
              <th style={{ padding: '0.45rem' }}>Interest</th>
              <th style={{ padding: '0.45rem' }}>Status</th>
              <th style={{ padding: '0.45rem' }}>Survey Date</th>
              <th style={{ padding: '0.45rem' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={13} style={{ padding: '1rem' }}>Loading farmer surveys...</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={13} style={{ padding: '1rem' }}>No farmer survey records found.</td></tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td style={{ padding: '0.45rem', fontWeight: 600 }}>{r.farmerName}</td>
                  <td style={{ padding: '0.45rem' }}>{r.mobile || '—'}</td>
                  <td style={{ padding: '0.45rem' }}>{r.village || '—'}</td>
                  <td style={{ padding: '0.45rem' }}>{r.salespersonName}</td>
                  <td style={{ padding: '0.45rem' }}>{r.total_adult_cows ?? '—'}</td>
                  <td style={{ padding: '0.45rem' }}>{r.total_adult_buffaloes ?? '—'}</td>
                  <td style={{ padding: '0.45rem' }}>{r.dailyMilkLitres} L</td>
                  <td style={{ padding: '0.45rem' }}>{r.current_feed_brand || '—'}</td>
                  <td style={{ padding: '0.45rem' }}>{Array.isArray(r.farmer_problems) && r.farmer_problems.length ? r.farmer_problems.join(', ') : '—'}</td>
                  <td style={{ padding: '0.45rem' }}>{r.interest_level || '—'}</td>
                  <td style={{ padding: '0.45rem' }}><span className="badge badge-info">{r.survey_status}</span></td>
                  <td style={{ padding: '0.45rem' }}>{r.updated_at ? new Date(r.updated_at).toLocaleDateString() : '—'}</td>
                  <td style={{ padding: '0.45rem', display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                    <button className="btn btn-secondary" onClick={() => setSelectedSurvey(r)} style={{ padding: '0.2rem 0.45rem', fontSize: '0.75rem' }}>
                      <Eye size={12} /> View Survey
                    </button>
                    <Link to={`/customers/${r.party_id}`} className="btn btn-secondary" style={{ padding: '0.2rem 0.45rem', fontSize: '0.75rem' }}>
                      Profile / Visits
                    </Link>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Survey Detail Modal */}
      {selectedSurvey && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div className="glass-panel" style={{ maxWidth: 680, width: '100%', maxHeight: '85vh', overflowY: 'auto', padding: '1.25rem', background: 'var(--bg-surface)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
              <h4 style={{ margin: 0 }}>Farmer Survey Details — {selectedSurvey.farmerName}</h4>
              <button className="btn btn-secondary" onClick={() => setSelectedSurvey(null)} style={{ padding: '0.25rem' }}><X size={16} /></button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem', fontSize: '0.88rem' }}>
              <div>Village / Tehsil / District: <strong>{[selectedSurvey.village, selectedSurvey.tehsil, selectedSurvey.district].filter(Boolean).join(', ') || '—'}</strong></div>
              <div>Salesperson: <strong>{selectedSurvey.salespersonName}</strong></div>
              <div>Cows (Total / Milking): <strong>{selectedSurvey.total_adult_cows ?? '—'} / {selectedSurvey.milking_cows ?? '—'}</strong></div>
              <div>Buffaloes (Total / Milking): <strong>{selectedSurvey.total_adult_buffaloes ?? '—'} / {selectedSurvey.milking_buffaloes ?? '—'}</strong></div>
              <div>Farmer-Reported Milk: <strong>{selectedSurvey.dailyMilkLitres} L/day</strong></div>
              <div>Measured Fat % (Cow / Buff): <strong>{selectedSurvey.cow_milk_fat_pct ?? '—'}% / {selectedSurvey.buffalo_milk_fat_pct ?? '—'}%</strong> ({selectedSurvey.fat_measurement_source || '—'})</div>
              <div>Feed Brand &amp; Daily Qty: <strong>{selectedSurvey.current_feed_brand || '—'} ({selectedSurvey.daily_concentrate_qty_kg ?? '—'} kg)</strong></div>
              <div>Monthly Feed Spend: <strong>{selectedSurvey.monthly_feed_expenditure ?? '—'}</strong></div>
              <div>Products Discussed: <strong>{Array.isArray(selectedSurvey.products_discussed) ? selectedSurvey.products_discussed.join(', ') : '—'}</strong></div>
              <div>Expected Monthly Req: <strong>{selectedSurvey.expected_monthly_requirement_kg ?? '—'} kg</strong></div>
              <div>Decision Maker: <strong>{selectedSurvey.decision_maker || '—'}</strong></div>
              <div>Next Follow-up: <strong>{selectedSurvey.next_follow_up_date || '—'}</strong></div>
            </div>
            <div style={{ marginTop: '0.75rem', fontSize: '0.88rem' }}>
              <div>Problems: <strong>{Array.isArray(selectedSurvey.farmer_problems) && selectedSurvey.farmer_problems.length ? selectedSurvey.farmer_problems.join(', ') : 'None'}</strong></div>
              <div>Remarks: <strong>{selectedSurvey.salesman_remarks || '—'}</strong></div>
            </div>
            <div style={{ marginTop: '1rem', display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
              <Link to={`/customers/${selectedSurvey.party_id}`} className="btn btn-primary">Open Farmer Profile &amp; Visit History</Link>
              <button className="btn btn-secondary" onClick={() => setSelectedSurvey(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
