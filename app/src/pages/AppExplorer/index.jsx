import React, { useEffect, useState, useCallback } from 'react';
import { RefreshCw, Layers, AlertCircle } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { fetchAppExplorerAssessment } from '../../lib/appExplorerData';
import AppSummaryCard from '../../components/app-explorer/AppSummaryCard';

export default function AppExplorer() {
  const [apps, setApps] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadAssessment = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const results = await fetchAppExplorerAssessment(supabase);
      setApps(results || []);
    } catch (err) {
      setError(err?.message || 'Failed to assess application data completeness.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAssessment();
  }, [loadAssessment]);

  return (
    <div style={{ padding: '24px', maxWidth: '1280px', margin: '0 auto' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: '16px',
          flexWrap: 'wrap',
          marginBottom: '24px',
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '10px',
                background: '#DCFCE7',
                color: '#16A34A',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Layers size={20} />
            </div>
            <h1 style={{ margin: 0, fontSize: '24px', fontWeight: 700, color: '#0F172A' }}>
              Business Apps at a Glance
            </h1>
          </div>
          <p style={{ margin: '6px 0 0', fontSize: '14px', color: '#64748B' }}>
            Explore applications, review modules and complete pending business data.
          </p>
        </div>

        <button
          type="button"
          onClick={loadAssessment}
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
          {loading ? 'Checking...' : 'Refresh'}
        </button>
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

      {loading && apps.length === 0 ? (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))',
            gap: '18px',
          }}
        >
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              style={{
                height: '164px',
                borderRadius: '14px',
                background: '#F1F5F9',
                border: '1px solid #E2E8F0',
              }}
            />
          ))}
        </div>
      ) : apps.length === 0 ? (
        <div
          style={{
            padding: '40px',
            textAlign: 'center',
            background: '#FFFFFF',
            borderRadius: '14px',
            border: '1px solid #E2E8F0',
            color: '#64748B',
          }}
        >
          No connected applications found.
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))',
            gap: '18px',
          }}
        >
          {apps.map((app) => (
            <AppSummaryCard key={app.id} app={app} />
          ))}
        </div>
      )}
    </div>
  );
}
