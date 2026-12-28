import React, { useEffect, useState, useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Search,
  ChevronLeft,
  ChevronRight,
  Phone,
  MessageSquare,
  RefreshCw,
  ArrowLeft,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import {
  SURVEY_STATUS,
  fetchFarmerDirectoryPage,
  fetchFarmerFollowUps,
} from '../../lib/farmerProfile';
import { buildTelLink, buildWhatsAppLink } from '../../lib/communicationHub';

export default function FarmerDirectory() {
  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState(
    searchParams.get('tab') === 'followups' ? 'followups' : 'directory'
  );
  useEffect(() => {
    const t = searchParams.get('tab');
    if (t === 'followups' || t === 'directory') setActiveTab(t);
  }, [searchParams]);
  const [staffList, setStaffList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notProvisioned, setNotProvisioned] = useState(false);
  const [error, setError] = useState('');
  const [rows, setRows] = useState([]);
  const [page, setPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const pageSize = 20;

  const [filters, setFilters] = useState({
    search: '',
    village: '',
    tehsil: '',
    district: '',
    salespersonId: 'ALL',
    minAnimals: '',
    maxAnimals: '',
    minMilk: '',
    maxMilk: '',
    feedBrand: '',
    productInterest: '',
    surveyStatus: 'ALL',
    interestLevel: 'ALL',
  });

  // Follow-ups state
  const [fuCategory, setFuCategory] = useState('Today');
  const [fuSalesperson, setFuSalesperson] = useState('ALL');
  const [fuTerritory, setFuTerritory] = useState('');
  const [followUps, setFollowUps] = useState([]);
  const [fuLoading, setFuLoading] = useState(false);

  useEffect(() => {
    supabase
      .from('app_users')
      .select('id, display_name, email')
      .eq('is_active', true)
      .order('display_name')
      .then(({ data }) => {
        if (data) setStaffList(data);
      });
  }, []);

  const loadDirectory = useCallback(
    async (targetPage = 1) => {
      setLoading(true);
      setError('');
      const res = await fetchFarmerDirectoryPage(supabase, filters, {
        page: targetPage,
        pageSize,
      });
      setNotProvisioned(Boolean(res.notProvisioned));
      setRows(res.rows || []);
      setTotalCount(res.totalCount || 0);
      setPage(res.page || 1);
      if (res.error) setError(res.error);
      setLoading(false);
    },
    [filters]
  );

  const loadFollowUps = useCallback(async () => {
    setFuLoading(true);
    const res = await fetchFarmerFollowUps(supabase, {
      category: fuCategory,
      salespersonId: fuSalesperson,
      territory: fuTerritory,
    });
    setFollowUps(res.rows || []);
    setFuLoading(false);
  }, [fuCategory, fuSalesperson, fuTerritory]);

  useEffect(() => {
    if (activeTab === 'directory') loadDirectory(1);
    else loadFollowUps();
  }, [activeTab, loadDirectory, loadFollowUps]);

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  return (
    <div className="animate-fade-in" style={{ paddingBottom: '3rem' }}>
      <div className="page-header" style={{ flexWrap: 'wrap', gap: '1rem', padding: '1rem 0', borderBottom: '1px solid var(--border)' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <Link to="/customers" className="btn btn-secondary" style={{ padding: '0.35rem 0.65rem' }}>
              <ArrowLeft size={16} /> Back
            </Link>
            <h1 style={{ margin: 0 }}>Dairy Farmer Directory &amp; Follow-ups</h1>
          </div>
          <p className="text-secondary" style={{ marginTop: '0.25rem' }}>
            Server-side paginated farmer search, survey tracking, and follow-up management.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <Link to="/customers/farmers/surveys" className="btn btn-secondary">
            Survey Reports
          </Link>
          <Link to="/customers/farmers/analytics" className="btn btn-secondary">
            Farmer Analytics
          </Link>
          <button
            className={`btn ${activeTab === 'directory' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setActiveTab('directory')}
          >
            Farmer Directory
          </button>
          <button
            className={`btn ${activeTab === 'followups' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setActiveTab('followups')}
          >
            Farmer Follow-ups
          </button>
        </div>
      </div>

      {activeTab === 'directory' ? (
        <div style={{ marginTop: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div className="glass-panel" style={{ padding: '1rem', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '0.65rem' }}>
            <div style={{ position: 'relative' }}>
              <Search size={14} style={{ position: 'absolute', left: '0.6rem', top: '0.65rem', color: 'var(--text-muted)' }} />
              <input
                type="text"
                placeholder="Name or Mobile..."
                value={filters.search}
                onChange={(e) => setFilters((p) => ({ ...p, search: e.target.value }))}
                style={{ width: '100%', padding: '0.45rem 0.5rem 0.45rem 2rem', borderRadius: 6, border: '1px solid var(--border)' }}
              />
            </div>
            <input type="text" placeholder="Village" value={filters.village} onChange={(e) => setFilters((p) => ({ ...p, village: e.target.value }))} style={{ padding: '0.45rem', borderRadius: 6, border: '1px solid var(--border)' }} />
            <input type="text" placeholder="Tehsil" value={filters.tehsil} onChange={(e) => setFilters((p) => ({ ...p, tehsil: e.target.value }))} style={{ padding: '0.45rem', borderRadius: 6, border: '1px solid var(--border)' }} />
            <input type="text" placeholder="District" value={filters.district} onChange={(e) => setFilters((p) => ({ ...p, district: e.target.value }))} style={{ padding: '0.45rem', borderRadius: 6, border: '1px solid var(--border)' }} />
            <select value={filters.salespersonId} onChange={(e) => setFilters((p) => ({ ...p, salespersonId: e.target.value }))} style={{ padding: '0.45rem', borderRadius: 6, border: '1px solid var(--border)' }}>
              <option value="ALL">All Salespersons</option>
              {staffList.map((u) => (
                <option key={u.id} value={u.id}>{u.display_name || u.email}</option>
              ))}
            </select>
            <input type="number" placeholder="Min Animals" value={filters.minAnimals} onChange={(e) => setFilters((p) => ({ ...p, minAnimals: e.target.value }))} style={{ padding: '0.45rem', borderRadius: 6, border: '1px solid var(--border)' }} />
            <input type="number" placeholder="Max Animals" value={filters.maxAnimals} onChange={(e) => setFilters((p) => ({ ...p, maxAnimals: e.target.value }))} style={{ padding: '0.45rem', borderRadius: 6, border: '1px solid var(--border)' }} />
            <input type="number" placeholder="Min Milk (L)" value={filters.minMilk} onChange={(e) => setFilters((p) => ({ ...p, minMilk: e.target.value }))} style={{ padding: '0.45rem', borderRadius: 6, border: '1px solid var(--border)' }} />
            <input type="number" placeholder="Max Milk (L)" value={filters.maxMilk} onChange={(e) => setFilters((p) => ({ ...p, maxMilk: e.target.value }))} style={{ padding: '0.45rem', borderRadius: 6, border: '1px solid var(--border)' }} />
            <input type="text" placeholder="Feed Brand" value={filters.feedBrand} onChange={(e) => setFilters((p) => ({ ...p, feedBrand: e.target.value }))} style={{ padding: '0.45rem', borderRadius: 6, border: '1px solid var(--border)' }} />
            <input type="text" placeholder="Product Interest" value={filters.productInterest} onChange={(e) => setFilters((p) => ({ ...p, productInterest: e.target.value }))} style={{ padding: '0.45rem', borderRadius: 6, border: '1px solid var(--border)' }} />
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
            <button className="btn btn-primary" onClick={() => loadDirectory(1)} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.35rem' }}>
              <RefreshCw size={14} /> Apply Filters
            </button>
          </div>

          {notProvisioned ? (
            <div className="glass-panel" style={{ padding: '1.25rem', background: '#fffbeb', border: '1px solid #f59e0b' }}>
              Proposal <code>268_sprint_FA_FARMER_FIRST_VISIT_SURVEY_01.sql</code> has not been applied to production yet.
            </div>
          ) : error ? (
            <div className="glass-panel" style={{ padding: '1rem', color: '#b91c1c' }}>{error}</div>
          ) : (
            <div className="glass-panel" style={{ padding: '1rem', overflowX: 'auto' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
                <span className="text-secondary">Total matching farmers: <strong>{totalCount}</strong></span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <button className="btn btn-secondary" disabled={page <= 1 || loading} onClick={() => loadDirectory(page - 1)} style={{ padding: '0.25rem 0.5rem' }}><ChevronLeft size={15} /></button>
                  <span style={{ fontSize: '0.85rem' }}>Page {page} of {totalPages}</span>
                  <button className="btn btn-secondary" disabled={page >= totalPages || loading} onClick={() => loadDirectory(page + 1)} style={{ padding: '0.25rem 0.5rem' }}><ChevronRight size={15} /></button>
                </div>
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.88rem' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--border)', textAlign: 'left' }}>
                    <th style={{ padding: '0.5rem' }}>Farmer</th>
                    <th style={{ padding: '0.5rem' }}>Mobile</th>
                    <th style={{ padding: '0.5rem' }}>Village / Tehsil / District</th>
                    <th style={{ padding: '0.5rem' }}>Animals</th>
                    <th style={{ padding: '0.5rem' }}>Milk (L/day)</th>
                    <th style={{ padding: '0.5rem' }}>Feed Brand</th>
                    <th style={{ padding: '0.5rem' }}>Survey / Interest</th>
                    <th style={{ padding: '0.5rem' }}>Next Follow-up</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr><td colSpan={8} style={{ padding: '1rem' }}>Loading farmers...</td></tr>
                  ) : rows.length === 0 ? (
                    <tr><td colSpan={8} style={{ padding: '1rem' }}>No matching farmer profiles found.</td></tr>
                  ) : (
                    rows.map((r) => {
                      const party = r.crm_parties || {};
                      const animals = (Number(r.total_adult_cows) || 0) + (Number(r.total_adult_buffaloes) || 0);
                      const milk = (Number(r.daily_cow_milk_litres) || 0) + (Number(r.daily_buffalo_milk_litres) || 0);
                      return (
                        <tr key={r.id} style={{ borderBottom: '1px solid var(--border)' }}>
                          <td style={{ padding: '0.5rem' }}>
                            <Link to={`/customers/${r.party_id}`} style={{ fontWeight: 600, color: 'var(--primary)' }}>
                              {party.display_name || party.legal_or_core_name || r.farm_name || 'Farmer'}
                            </Link>
                          </td>
                          <td style={{ padding: '0.5rem' }}>{party.mobile || '—'}</td>
                          <td style={{ padding: '0.5rem' }}>{[r.village, r.tehsil, r.district].filter(Boolean).join(', ') || '—'}</td>
                          <td style={{ padding: '0.5rem' }}>{animals}</td>
                          <td style={{ padding: '0.5rem' }}>{milk} L</td>
                          <td style={{ padding: '0.5rem' }}>{r.current_feed_brand || '—'}</td>
                          <td style={{ padding: '0.5rem' }}>
                            <span className="badge badge-info">{r.survey_status}</span>{' '}
                            {r.interest_level && <span className="badge badge-warning">{r.interest_level}</span>}
                          </td>
                          <td style={{ padding: '0.5rem' }}>{r.next_follow_up_date || '—'}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div style={{ marginTop: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div className="glass-panel" style={{ padding: '1rem', display: 'flex', gap: '0.65rem', flexWrap: 'wrap', alignItems: 'center' }}>
            {['Today', 'Overdue', 'Upcoming', 'Completed'].map((cat) => (
              <button
                key={cat}
                className={`btn ${fuCategory === cat ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setFuCategory(cat)}
              >
                {cat}
              </button>
            ))}
            <select value={fuSalesperson} onChange={(e) => setFuSalesperson(e.target.value)} style={{ padding: '0.45rem', borderRadius: 6, border: '1px solid var(--border)' }}>
              <option value="ALL">All Salespersons</option>
              {staffList.map((u) => (
                <option key={u.id} value={u.id}>{u.display_name || u.email}</option>
              ))}
            </select>
            <input
              type="text"
              placeholder="Village / Territory..."
              value={fuTerritory}
              onChange={(e) => setFuTerritory(e.target.value)}
              style={{ padding: '0.45rem', borderRadius: 6, border: '1px solid var(--border)' }}
            />
          </div>

          <div className="glass-panel" style={{ padding: '1rem' }}>
            {fuLoading ? (
              <div>Loading follow-ups...</div>
            ) : followUps.length === 0 ? (
              <div className="text-secondary">No farmer follow-ups match the selected filters.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                {followUps.map((f) => {
                  const tel = buildTelLink(f.partyMobile);
                  const wa = buildWhatsAppLink(f.partyMobile, `Namaste ${f.partyName}`);
                  return (
                    <div key={f.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', borderBottom: '1px solid var(--border)', paddingBottom: '0.65rem' }}>
                      <div>
                        <Link to={`/customers/${f.party_id}`} style={{ fontWeight: 600, color: 'var(--primary)' }}>{f.partyName}</Link>{' '}
                        <span className="text-secondary">({f.partyMobile || 'No Mobile'}) • {f.partyTerritory || '—'}</span>
                        <div style={{ fontSize: '0.82rem', marginTop: '0.2rem' }}>
                          Due: <strong>{f.due_at ? new Date(f.due_at).toLocaleString() : '—'}</strong> • {f.notes || 'Follow-up'}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '0.45rem' }}>
                        {tel && <a href={tel} className="btn btn-secondary" style={{ padding: '0.3rem 0.6rem', fontSize: '0.8rem' }}><Phone size={13} /> Call</a>}
                        {wa && <a href={wa} target="_blank" rel="noreferrer" className="btn btn-secondary" style={{ padding: '0.3rem 0.6rem', fontSize: '0.8rem' }}><MessageSquare size={13} /> WhatsApp</a>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
