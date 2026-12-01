import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ArrowLeft, RefreshCw, AlertCircle, CheckCircle2, AlertTriangle, Link2Off } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { fetchAppExplorerAssessment, MODULE_STATUS } from '../../lib/appExplorerData';
import ModuleStatusCard from '../../components/app-explorer/ModuleStatusCard';

const FILTER_OPTIONS = [
  'All',
  MODULE_STATUS.INCOMPLETE,
  MODULE_STATUS.NEEDS_REVIEW,
  MODULE_STATUS.COMPLETE,
  MODULE_STATUS.NOT_CONNECTED,
];

export default function AppExplorerDetail() {
  const { appId } = useParams();
  const [appData, setAppData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [statusFilter, setStatusFilter] = useState('All');

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const results = await fetchAppExplorerAssessment(supabase, appId);
      setAppData(results && results.length > 0 ? results[0] : null);
    } catch (err) {
      setError(err?.message || 'Failed to load module assessment.');
    } finally {
      setLoading(false);
    }
  }, [appId]);

  useEffect(() => {
    setStatusFilter('All');
    loadDetail();
  }, [loadDetail]);

  const filteredModules = useMemo(() => {
    if (!appData?.modules) return [];
    if (statusFilter === 'All') return appData.modules;
    return appData.modules.filter((m) => m.status === statusFilter);
  }, [appData, statusFilter]);

  return (
    <div style={{ padding: '24px', maxWidth: '1100px', margin: '0 auto' }}>
      <div style={{ marginBottom: '16px' }}>
        <Link
          to="/app-explorer"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '13px',
            fontWeight: 600,
            color: '#475569',
            textDecoration: 'none',
          }}
        >
          <ArrowLeft size={15} /> Back to App Explorer
        </Link>
      </div>

      {error && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '14px 16px',
            borderRadius: '12px',
            background: '#FEF2F2',
            border: '1px solid #FECACA',
            color: '#B91C1C',
            marginBottom: '20px',
            fontSize: '14px',
          }}
        >
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      {loading && !appData ? (
        <div style={{ padding: '32px', background: '#FFFFFF', borderRadius: '14px', border: '1px solid #E2E8F0', color: '#64748B' }}>
          Loading module assessment...
        </div>
      ) : !appData ? (
        <div style={{ padding: '32px', background: '#FFFFFF', borderRadius: '14px', border: '1px solid #E2E8F0', color: '#64748B' }}>
          Application &ldquo;{appId}&rdquo; was not found.
        </div>
      ) : (
        <>
          <div
            style={{
              background: '#FFFFFF',
              border: '1px solid #E2E8F0',
              borderRadius: '14px',
              padding: '20px 24px',
              marginBottom: '20px',
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: '16px',
              flexWrap: 'wrap',
            }}
          >
            <div>
              <h1 style={{ margin: 0, fontSize: '22px', fontWeight: 700, color: '#0F172A' }}>
                {appData.name}
              </h1>
              <p style={{ margin: '4px 0 12px', fontSize: '14px', color: '#64748B' }}>
                {appData.description}
              </p>

              <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap', fontSize: '13px' }}>
                <span style={{ fontWeight: 700, color: '#0F172A' }}>
                  Completeness: {typeof appData.completenessPct === 'number' ? `${appData.completenessPct}%` : 'Pending'}
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', color: '#15803D', fontWeight: 600 }}>
                  <CheckCircle2 size={15} /> {appData.completeModules} Complete
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', color: '#B45309', fontWeight: 600 }}>
                  <AlertCircle size={15} /> {appData.incompleteModules} Incomplete
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', color: '#C2410C', fontWeight: 600 }}>
                  <AlertTriangle size={15} /> {appData.needsReviewModules} Needs Review
                </span>
                {appData.notConnectedModules > 0 && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', color: '#475569', fontWeight: 600 }}>
                    <Link2Off size={15} /> {appData.notConnectedModules} Not Connected
                  </span>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={loadDetail}
              disabled={loading}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '9px 16px',
                borderRadius: '10px',
                border: '1px solid #CBD5E1',
                background: '#FFFFFF',
                color: '#0F172A',
                fontSize: '13px',
                fontWeight: 600,
                cursor: loading ? 'not-allowed' : 'pointer',
                opacity: loading ? 0.65 : 1,
              }}
            >
              <RefreshCw size={15} />
              {loading ? 'Refreshing...' : 'Refresh'}
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '16px' }}>
            {FILTER_OPTIONS.map((opt) => {
              const active = statusFilter === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setStatusFilter(opt)}
                  style={{
                    padding: '6px 14px',
                    borderRadius: '999px',
                    fontSize: '13px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    border: active ? '1px solid #16A34A' : '1px solid #CBD5E1',
                    background: active ? '#16A34A' : '#FFFFFF',
                    color: active ? '#FFFFFF' : '#334155',
                  }}
                >
                  {opt}
                </button>
              );
            })}
          </div>

          <div style={{ display: 'grid', gap: '14px' }}>
            {filteredModules.length === 0 ? (
              <div
                style={{
                  padding: '28px',
                  textAlign: 'center',
                  background: '#FFFFFF',
                  borderRadius: '12px',
                  border: '1px solid #E2E8F0',
                  color: '#64748B',
                  fontSize: '14px',
                }}
              >
                No modules match &ldquo;{statusFilter}&rdquo;.
              </div>
            ) : (
              filteredModules.map((mod) => <ModuleStatusCard key={mod.id} mod={mod} />)
            )}
          </div>
        </>
      )}
    </div>
  );
}
